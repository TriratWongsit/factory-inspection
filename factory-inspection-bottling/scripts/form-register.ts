// Suggestions verified against the existing machine registries, for a
// workbook and sheet heading that agree. The admin confirms the asset at import.
const matches: ReadonlyArray<readonly [RegExp, RegExp, string]> = [
  [
    /(?<!De-)Robot palletizer/i,
    /^เครื่อง Robot palletizer Line 1$/i,
    "TD-1900000624",
  ],
  [/Bottle Washer/i, /^Bottle Washer$/i, "TD-1900000124"],
  [/_Filler_/i, /^Filler$/i, "TD-1900000126"],
  [/_Labeller_/i, /^Labeller$/i, "TD-1900000128"],
  [/_EBI_/i, /^Empty Bottle Inspector$/i, "TD-1900000470"],
  [/_Packer_/i, /^Packer$/i, "TD-1900000019-3"],
  [/_Carton Erector_/i, /^Carton Erector$/i, "TD-1900000019-1"],
  [/_Robot Press Partition_/i, /^Robot Press Partition$/i, "TD-1900000695"],
  [
    /Vision Fill & Cap/i,
    /^Vision Inspection Fill Level\s*&\s*Cap$/i,
    "TD-1900000956",
  ],
  [
    /Vision Tax & Label/i,
    /^Vision Inspection (?:Tax\s*&\s*Label|Label\s*&\s*Tax Strip)$/i,
    "TD-1900000957",
  ],
];

export function suggestRegisteredAsset(filename: string, header: string) {
  const name = header.replace(/\s+/g, " ").trim();
  return (
    matches.find(
      ([workbook, title]) => workbook.test(filename) && title.test(name),
    )?.[2] ?? ""
  );
}
