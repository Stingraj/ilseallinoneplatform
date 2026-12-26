'use server';

import { revalidatePath } from 'next/cache';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { certificateDetails, createVerifyCode } from '@/lib/certificates/codes';
import { nextNumber } from '@/lib/invoices/totals';
import { SITE } from '@/lib/site/config';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { dayIn, isDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';

type Result = { success: boolean; error?: string | null; id?: string };

export async function issueCertificateAction(formData: FormData): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const text = (name: string) => String(formData.get(name) ?? '').trim();
  const issuedOn = text('issued_on') || dayIn((await studioSettings(client)).timezone);
  if (!isDay(issuedOn)) return { success: false, error: 'Choose the day of issue.' };

  const year = Number(issuedOn.slice(0, 4));
  const [artwork, profile, contact, numbers] = await Promise.all([
    client.from('artworks').select('*').eq('id', text('artwork_id')).maybeSingle(),
    client.from('artist_profile').select('full_name').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    text('contact_id') ? client.from('contacts').select('id, name').eq('id', text('contact_id')).maybeSingle() : null,
    client.from('artwork_certificates').select('certificate_number').like('certificate_number', `COA-${year}-%`),
  ]);
  if (numbers.error) return { success: false, error: isMissingSchema(numbers.error) ? EXTRAS_HINT : numbers.error.message };
  if (!artwork.data) return { success: false, error: 'Choose an artwork from the archive.' };

  const details = certificateDetails(artwork.data, profile.data?.full_name || SITE.artistName);
  let number = nextNumber(numbers.data.map((row) => row.certificate_number), year, 'COA');
  // Somebody else can take the number in the meantime: it exists once in the database, and the next one is tried.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: created, error: problem } = await client.from('artwork_certificates').insert({
      artwork_id: artwork.data.id, certificate_number: number, verify_code: createVerifyCode(), details,
      contact_id: contact?.data?.id ?? null, issued_to: text('issued_to').slice(0, 200) || contact?.data?.name || null, issued_on: issuedOn,
    }).select('id').single();
    if (!problem) {
      if (contact?.data) {
        const { error: note } = await client.from('contact_interactions').insert({ contact_id: contact.data.id, kind: 'note', summary: `Certificate ${number} issued for “${details.title}”`, artwork_id: artwork.data.id });
        if (note) console.error('Certificate issued, but not noted with the collector', note.message);
      }
      revalidatePath('/studio/archive/certificates');
      return { success: true, id: created.id };
    }
    if (problem.code !== '23505') return { success: false, error: problem.message };
    number = nextNumber([number], year, 'COA');
  }
  return { success: false, error: 'The number was taken by another certificate. Please try again.' };
}

export async function withdrawCertificateAction(id: string, reason: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { data, error: problem } = await client.from('artwork_certificates').update({ revoked_at: new Date().toISOString(), revoke_reason: reason.trim().slice(0, 500) || null }).eq('id', id).is('revoked_at', null).select('id');
  if (problem) return { success: false, error: problem.message };
  if (!data.length) return { success: false, error: 'This certificate was already withdrawn.' };
  revalidatePath('/studio/archive/certificates');
  return { success: true };
}
