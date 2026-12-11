# Synthetic PDF qualification, executed only inside the disposable isolated container.
import io, sys, re, math, struct, zlib
from pypdf import PdfReader
from pypdf.generic import DictionaryObject, ArrayObject, IndirectObject, NameObject
import pypdfium2 as pdfium

class Rejected(Exception):
    pass

def require(condition):
    if not condition:
        raise Rejected()

def preview():
    data = sys.stdin.buffer.read(10485761)
    require(0 < len(data) <= 10485760)
    require(re.match(rb"^%PDF-(?:1\.[0-7]|2\.0)[\r\n]", data) is not None)
    require(data.rstrip(b"\r\n \t").endswith(b"%%EOF"))
    reader = PdfReader(io.BytesIO(data), strict=True)
    require(not reader.is_encrypted)
    require("/Prev" not in reader.trailer and "/XRefStm" not in reader.trailer)
    # Deliberately conservative subset. No actions, links, annotations, forms,
    # embedded files, external content references, multimedia, or name trees.
    deny = {"/A", "/AA", "/OpenAction", "/AcroForm", "/XFA", "/Annots",
            "/Names", "/JavaScript", "/JS", "/EmbeddedFiles", "/EF",
            "/AF", "/Launch", "/RichMedia", "/Movie", "/Sound", "/Rendition",
            "/SubmitForm", "/ImportData", "/GoToR", "/GoToE", "/URI",
            "/F", "/FFilter", "/FDecodeParms", "/Collection", "/3D"}
    forbidden_types = {"/Action", "/Filespec", "/EmbeddedFile", "/RichMedia", "/3D"}
    seen = set()
    budget = 0
    def walk(value, depth=0):
        nonlocal budget
        budget += 1
        require(depth <= 48 and budget <= 25000)
        if isinstance(value, IndirectObject):
            ident = (value.idnum, value.generation)
            if ident in seen:
                return
            seen.add(ident)
            require(len(seen) <= 3000)
            walk(value.get_object(), depth+1)
        elif isinstance(value, DictionaryObject):
            require(not (set(map(str, value.keys())) & deny))
            require(str(value.get("/Type", "")) not in forbidden_types)
            for child in value.values():
                walk(child, depth+1)
        elif isinstance(value, ArrayObject):
            for child in value:
                walk(child, depth+1)
    walk(reader.trailer)
    # Check all objects in the strict reader's cross-reference index, not just the root.
    for generation, entries in reader.xref.items():
        for ident in entries:
            if ident != 0 and generation != 65535:
                walk(IndirectObject(ident, generation, reader))
    for ident in reader.xref_objStm:
        walk(IndirectObject(ident, 0, reader))
    count = len(reader.pages)
    require(1 <= count <= 5)
    for page in reader.pages:
        for box in (page.mediabox, page.cropbox):
            w, h = float(box.width), float(box.height)
            require(math.isfinite(w) and math.isfinite(h) and 1 <= w <= 14400 and 1 <= h <= 14400)
        require(float(page.get("/UserUnit", 1)) == 1)
    with pdfium.PdfDocument(data) as doc:
        require(len(doc) == count)
        page = doc[0]
        try:
            w, h = page.get_size()
            require(math.isfinite(w) and math.isfinite(h) and 1 <= w <= 14400 and 1 <= h <= 14400)
            scale = min(1, 767 / max(w, h))
            bitmap = page.render(scale=scale, rev_byteorder=True, draw_annots=False)
            try:
                width, height = bitmap.width, bitmap.height
                require(1 <= width <= 768 and 1 <= height <= 768 and bitmap.n_channels == 3)
                raw = bytes(bitmap.buffer)
                rows = b"".join(b"\0" + raw[y*bitmap.stride:y*bitmap.stride+width*3] for y in range(height))
            finally:
                bitmap.close()
        finally:
            page.close()
    def chunk(name, payload):
        body = name + payload
        return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body))
    output = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    require(len(output) <= 2097152)
    sys.stdout.buffer.write(output)

try:
    preview()
except Exception:
    # Never disclose document content or parser diagnostics.
    sys.stderr.write("PDF_CANDIDATE_REJECTED")
    sys.exit(2)
