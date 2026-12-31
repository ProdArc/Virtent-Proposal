"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser, requireSession } from "@/lib/auth";
import { removeAvatar, uploadAvatar } from "@/lib/profile";

export interface AvatarResult {
  error?: string;
}

async function changeAvatar(change: (username: string) => Promise<void>): Promise<AvatarResult> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  const username = await getSessionUser();
  if (!username) return { error: "Não autorizado." };

  try {
    await change(username);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Não foi possível salvar a foto." };
  }
  // A foto também aparece no cabeçalho do celular, que é do layout.
  revalidatePath("/financeiro", "layout");
  return {};
}

export async function uploadAvatarAction(formData: FormData): Promise<AvatarResult> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Selecione uma foto." };
  return changeAvatar((username) => uploadAvatar(username, file));
}

export async function removeAvatarAction(): Promise<AvatarResult> {
  return changeAvatar(removeAvatar);
}
