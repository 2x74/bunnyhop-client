// src/version.ts bundled a second time as a file of its own, for its notes (ui/changelog.ts).
declare module "*/version?notes" {
  export const CHANGELOG: import("./version").ChangelogEntry[];
}
