// Handles are the address of a member's page: lowercase, letters, digits and
// underscores, 3 to 24 characters, never starting or ending with an underscore.
export function normalizeHandle(value) {
  const handle = String(value).trim().replace(/^@+/, "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$/.test(handle))
    throw Error("Use 3–24 letters, digits or underscores.");
  return handle;
}

// A name for a member when they have not written one, and never a bare address.
export function displayName(profile) {
  if (!profile) return "A reader";
  return profile.name?.trim() || "@" + profile.handle;
}
