export const ARENA_BG_URL = "/assets/arena-bg.jpg";

export function getFighterAvatarUrl(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes("arcane") || n.includes("weaver")) return "/assets/arcane-weaver.jpg";
  if (n.includes("iron") || n.includes("vanguard")) return "/assets/iron-vanguard.jpg";
  if (n.includes("blade") || n.includes("ronin")) return "/assets/blade-ronin.jpg";
  if (n.includes("crimson") || n.includes("hunter")) return "/assets/crimson-hunter.jpg";
  if (n.includes("frost") || n.includes("tactician")) return "/assets/frost-tactician.jpg";
  if (n.includes("thunder") || n.includes("monk")) return "/assets/thunder-monk.jpg";
  if (n.includes("sylph") || n.includes("mage")) return "/assets/sylph-mage.jpg";
  return null;
}

export function getFighterInitials(name: string): string {
  const parts = name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
