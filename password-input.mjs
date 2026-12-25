export async function readPassword(readHidden, ask, key) {
  for (;;) {
    const raw = await readHidden();
    const trimmed = raw.trim();
    if (!trimmed || trimmed === key || /^postgres(ql)?:\/\//i.test(trimmed)) {
      console.log("Paste only the database password. Please try again.");
      continue;
    }
    if (raw === trimmed) return raw;
    for (;;) {
      const choice = (await ask("Extra whitespace detected. 1 = remove, 2 = keep, 3 = paste again > ")).trim().toLowerCase();
      if (choice === "1") return trimmed;
      if (choice === "2" || choice === "yes") return raw;
      if (choice === "3") break;
    }
  }
}
