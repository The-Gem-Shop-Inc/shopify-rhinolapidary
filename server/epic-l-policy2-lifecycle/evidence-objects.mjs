import { evidenceError, readExactly, sha256 } from './evidence-image.mjs';

const objectKey = (reference) => {
  if (typeof reference !== 'string' || !/^b11obj_[a-f0-9-]{36}$/.test(reference)) throw evidenceError('EVIDENCE_STORAGE_REFERENCE');
  return 'custody/' + reference;
};

export function createEvidenceObjects(bucket) {
  return {
    async create(reference, bytes, digest) {
      await bucket.put(objectKey(reference),bytes,{
        onlyIf: { etagDoesNotMatch:'*' },
        sha256:digest,
        httpMetadata:{contentType:'application/octet-stream'},
      });
    },
    async head(reference) {
      const object = await bucket.head(objectKey(reference));
      return object && { size:object.size, etag:object.etag };
    },
    async verified(reference, size, digest) {
      const object = await bucket.get(objectKey(reference));
      if (!object?.body) throw evidenceError('EVIDENCE_STORAGE_MISSING');
      if (object.size !== size) {
        await object.body.cancel();
        throw evidenceError('EVIDENCE_INTEGRITY');
      }
      const bytes = await readExactly(object.body,size);
      if (await sha256(bytes) !== digest) throw evidenceError('EVIDENCE_INTEGRITY');
      return bytes;
    },
    async list(cursor) {
      const page = await bucket.list({prefix:'custody/',limit:20,cursor});
      return { references:page.objects.map(({key}) => key.slice('custody/'.length)), cursor:page.truncated ? page.cursor : null };
    },
    async removeVerified(reference,size,digest,confirmAuthority) {
      const key=objectKey(reference);
      if (typeof confirmAuthority!=='function') throw evidenceError('EVIDENCE_REMOVAL_DENIED');
      await this.verified(reference,size,digest);
      await confirmAuthority();
      await bucket.delete(key);
      if (await bucket.head(key)) throw evidenceError('EVIDENCE_REMOVAL_UNCERTAIN');
    },
  };
}
