import { api, ProviderError } from '../http.ts';
import { safeFetch } from '../url-guard.ts';
import type { Credentials } from './email.ts';
import { GRAPH } from './messaging.ts';

export interface SocialPost { body: string; media_url?: string | null; link_url?: string | null }

/** Publishes one post on one network and returns its address or id. */
export async function publishPost(network: string, c: Credentials, post: SocialPost): Promise<string> {
  const token = { authorization: `Bearer ${c.access_token}` };
  if (network === 'facebook') {
    const page = encodeURIComponent(c.page_id);
    const { data } = post.media_url
      ? await api<{ id: string; post_id?: string }>(`${GRAPH()}/${page}/photos`, { headers: token, json: { url: post.media_url, caption: [post.body, post.link_url].filter(Boolean).join('\n\n') } })
      : await api<{ id: string; post_id?: string }>(`${GRAPH()}/${page}/feed`, { headers: token, json: { message: post.body, link: post.link_url || undefined } });
    return data.post_id ?? data.id;
  }
  if (network === 'instagram') {
    if (!post.media_url) throw new ProviderError('Instagram posts need a picture.', { permanent: true });
    const user = encodeURIComponent(c.user_id);
    const { data: draft } = await api<{ id: string }>(`${GRAPH()}/${user}/media`, { headers: token, json: { image_url: post.media_url, caption: [post.body, post.link_url].filter(Boolean).join('\n\n') } });
    // Meta downloads the picture first; publishing too early is refused, so look a few times.
    for (let i = 0; i < 6; i++) {
      const { data: state } = await api<{ status_code?: string }>(`${GRAPH()}/${encodeURIComponent(draft.id)}?fields=status_code`, { headers: token });
      if (state.status_code === 'ERROR') throw new ProviderError('Instagram could not use this picture. It must be a JPEG on a public address.', { permanent: true });
      if (!state.status_code || state.status_code === 'FINISHED') break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    const { data } = await api<{ id: string }>(`${GRAPH()}/${user}/media_publish`, { headers: token, json: { creation_id: draft.id } });
    return data.id;
  }
  if (network === 'linkedin') {
    const version = /^\d{6}$/.test(process.env.LINKEDIN_VERSION ?? '') ? process.env.LINKEDIN_VERSION! : '202611';
    const common = { ...token, 'linkedin-version': version, 'x-restli-protocol-version': '2.0.0' };
    const picture = post.media_url ? await linkedInPicture(c.author, common, post.media_url) : null;
    const { headers } = await api('https://api.linkedin.com/rest/posts', {
      headers: common,
      // LinkedIn reads ( ) [ ] { } < > @ | ~ _ * and \ as formatting unless they are escaped.
      json: { author: c.author, commentary: [post.body, picture && post.link_url].filter(Boolean).join('\n\n').replace(/[\\|{}@[\]()<>#*_~]/g, (x) => `\\${x}`), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false, ...(picture ? { content: { media: { id: picture } } } : post.link_url ? { content: { article: { source: post.link_url, title: post.body.split('\n')[0].slice(0, 100) || post.link_url } } } : {}) },
    });
    return headers.get('x-restli-id') ?? 'published';
  }
  throw new ProviderError('This network is not supported.', { permanent: true });
}

/** LinkedIn does not fetch pictures itself: they are uploaded first, and the post then refers to them. */
async function linkedInPicture(owner: string, headers: Record<string, string>, address: string): Promise<string> {
  const file = await safeFetch(address, { maxBytes: 10_000_000, timeoutMs: 20_000 });
  if (file.status !== 200 || !/^image\/(png|jpeg|gif)/.test(String(file.headers['content-type']))) throw new ProviderError('LinkedIn needs a PNG, JPEG or GIF picture on a public address.', { permanent: true });
  const { data } = await api<{ value?: { uploadUrl: string; image: string } }>('https://api.linkedin.com/rest/images?action=initializeUpload', { headers, json: { initializeUploadRequest: { owner } } });
  if (!data.value || !/^https:\/\/([\w-]+\.)*linkedin\.com\//.test(data.value.uploadUrl)) throw new ProviderError('LinkedIn did not accept the picture.');
  await api(data.value.uploadUrl, { method: 'PUT', headers: { authorization: headers.authorization, 'content-type': 'application/octet-stream' }, body: new Uint8Array(file.bytes), timeoutMs: 60_000 });
  return data.value.image;
}

export async function testSocial(network: string, c: Credentials): Promise<string> {
  const token = { authorization: `Bearer ${c.access_token}` };
  if (network === 'linkedin') {
    if (!/^urn:li:(person|organization):[\w-]+$/.test(c.author ?? '')) throw new ProviderError('The author must look like urn:li:organization:123 or urn:li:person:abc.');
    return 'The author looks right. LinkedIn checks the token when the first post is published.';
  }
  const { data } = await api<{ name?: string; username?: string }>(`${GRAPH()}/${encodeURIComponent(network === 'facebook' ? c.page_id : c.user_id)}?fields=${network === 'facebook' ? 'name' : 'username'}`, { headers: token });
  return `Connected to ${data.name ?? data.username}.`;
}

/* ── Advertising audiences ──────────────────────────────────────────────────────────────────────────── */

/** Replaces the members of a Meta Custom Audience with the given hashed addresses, creating the audience when needed. */
export async function syncMetaAudience(c: Credentials, audience: { name: string; remoteId?: string | null }, hashes: string[]): Promise<string> {
  const token = { authorization: `Bearer ${c.access_token}` };
  let id = audience.remoteId;
  if (!id) {
    const account = String(c.ad_account_id).startsWith('act_') ? c.ad_account_id : `act_${c.ad_account_id}`;
    const { data } = await api<{ id: string }>(`${GRAPH()}/${encodeURIComponent(account)}/customaudiences`, { headers: token, json: { name: audience.name, subtype: 'CUSTOM', customer_file_source: 'USER_PROVIDED_ONLY', description: 'Kept up to date automatically' } });
    id = data.id;
  }
  const size = 5000;
  const batches = Math.max(1, Math.ceil(hashes.length / size));
  const session = Date.now();
  for (let i = 0; i < batches; i++) {
    await api(`${GRAPH()}/${encodeURIComponent(id)}/usersreplace`, { headers: token, json: { session: { session_id: session, batch_seq: i + 1, last_batch_flag: i === batches - 1, estimated_num_total: hashes.length }, payload: { schema: 'EMAIL_SHA256', data: hashes.slice(i * size, (i + 1) * size) } }, timeoutMs: 60_000 });
  }
  return id;
}
export async function testAds(c: Credentials): Promise<string> {
  const account = String(c.ad_account_id).startsWith('act_') ? c.ad_account_id : `act_${c.ad_account_id}`;
  const { data } = await api<{ name?: string }>(`${GRAPH()}/${encodeURIComponent(account)}?fields=name`, { headers: { authorization: `Bearer ${c.access_token}` } });
  return `Connected to ${data.name ?? account}.`;
}
