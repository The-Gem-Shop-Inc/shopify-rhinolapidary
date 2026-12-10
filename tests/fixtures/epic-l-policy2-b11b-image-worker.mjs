import { inspectPng,limits,readExactly,sha256 } from '../../server/epic-l-policy2-lifecycle/evidence-image.mjs';

export default {
  async fetch(request,env) {
    if (env.B11B_IMAGE_FIXTURE!=='LOCAL_ONLY' || request.method!=='POST') return new Response(null,{status:404});
    try {
      const bytes=await readExactly(request.body,Number(request.headers.get('X-Fixture-Bytes')));
      const mediaType=await inspectPng(bytes);
      return Response.json({mediaType,digest:await sha256(bytes),maxBufferedInputBytes:limits.bytesPerFile});
    } catch (error) {
      return Response.json({code:error.code || 'EVIDENCE_VALIDATION_UNAVAILABLE'},{status:422});
    }
  },
};
