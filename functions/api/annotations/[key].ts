import { AnnotationChangedError, AnnotationConflictError, deleteAnnotation, saveAnnotation } from '../../../server/annotations';
import { json, requireAdmin, type Env } from '../../../server/auth';
import { forgetRead } from '../../../server/public-read';
import { isValidKey } from '../../../src/lib/annotations';

const MAX_BODY_BYTES = 16_384;

function keyParam(params: Record<string, string | string[]>): string | null {
  try {
    const key = typeof params.key === 'string' ? decodeURIComponent(params.key) : '';
    return isValidKey(key) ? key : null;
  } catch {
    return null; // a "%" that stands for nothing
  }
}

/** Create or replace one annotation. Admin only. */
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const key = keyParam(params);
  if (!key) return json({ error: 'Invalid annotation key.' }, 400);
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) {
    return json({ error: 'Send JSON.' }, 415);
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'Body too large.' }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Body is not valid JSON.' }, 400);
  }
  // Notes with nothing in them delete the stored ones, so anything that is no notes at all is refused.
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Send the notes as an object.' }, 400);
  try {
    const saved = await saveAnnotation(env.DB, key, body);
    await forgetRead(request, '/api/annotations');
    return json({ key, ...saved });
  } catch (err) {
    if (err instanceof AnnotationChangedError) return json({ error: err.message, current: err.current }, 409);
    if (err instanceof AnnotationConflictError) return json({ error: err.message }, 409);
    throw err;
  }
};

/** Remove one annotation. Admin only. */
export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const key = keyParam(params);
  if (!key) return json({ error: 'Invalid annotation key.' }, 400);
  await deleteAnnotation(env.DB, key);
  await forgetRead(request, '/api/annotations');
  return json({ key, annotation: null });
};
