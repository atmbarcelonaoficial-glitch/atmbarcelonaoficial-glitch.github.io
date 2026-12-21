export function avatarInitial({ name, email }: { name?: string; email: string }) {
  const displayName = name?.trim() || email.trim();
  const [first] = displayName.normalize("NFC").match(/\p{L}|\p{N}/u) ?? [];
  return first ? Array.from(first.toLocaleUpperCase("ca"))[0] : "?";
}
