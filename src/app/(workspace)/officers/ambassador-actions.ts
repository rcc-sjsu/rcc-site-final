'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { requireOfficerAccess } from '@/lib/officers/access';
import {
  removeAmbassador,
  validateAmbassadorDeleteForm,
  validateAmbassadorForm,
  writeAmbassador,
} from '@/lib/officers/ambassadors';
import { canEditListings } from '@/lib/officers/email';
import { persistOfficerForm, type FormResult } from '@/lib/officers/form-actions';
import { deleteListingImage, isUploadedListingImage } from '@/lib/officers/storage';

function scheduleHeadshotCleanup(url: string | null) {
  if (!url || !isUploadedListingImage(url)) return;
  after(() => deleteListingImage(url, true));
}

function revalidateAmbassadorPages() {
  revalidatePath('/ambassadors');
  revalidatePath('/dashboard');
}

export async function saveAmbassador(_: FormResult, form: FormData): Promise<FormResult> {
  const access = await requireOfficerAccess();
  if (!canEditListings(access.role)) return { message: 'You don’t have permission to edit.' };
  const parsed = validateAmbassadorForm(form);
  if (!parsed.data) return parsed.error;

  const { original, values } = parsed.data;
  let fieldFailure: FormResult | undefined;
  const failure = await persistOfficerForm(async () => {
    const result = await writeAmbassador(access.email, original, values);
    if (result.error) {
      fieldFailure = result.error;
      return false;
    }
    scheduleHeadshotCleanup(result.data);
    return true;
  }, 'listing');
  if (fieldFailure) return fieldFailure;
  if (failure) return failure;

  revalidateAmbassadorPages();
  return { message: original ? 'Ambassador changes saved.' : 'Ambassador added.', success: true };
}

export async function deleteAmbassador(_: FormResult, form: FormData): Promise<FormResult> {
  const access = await requireOfficerAccess();
  if (!canEditListings(access.role)) return { message: 'You don’t have permission to edit.' };
  const parsed = validateAmbassadorDeleteForm(form);
  if (!parsed.data) return parsed.error;

  const key = parsed.data;
  const failure = await persistOfficerForm(async () => {
    const released = await removeAmbassador(access.email, key);
    scheduleHeadshotCleanup(released);
    return true;
  }, 'listing');
  if (failure) return failure;

  revalidateAmbassadorPages();
  return { message: 'Ambassador deleted.', success: true };
}
