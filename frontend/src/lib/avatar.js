// Every account gets a generated avatar in the CUPA periwinkle family, seeded by its account id.
// Same account, same picture, on every screen. No photo is fetched and nothing leaves the page.
export const AVATAR_TONES = ["#5A62E6"];

export function avatarSeed(user) {
  if (!user) return "cupa";
  return String(user.id ?? user.email ?? user.name ?? "cupa");
}
