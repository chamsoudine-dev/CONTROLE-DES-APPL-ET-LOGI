// Comparaison ligne à ligne (plus longue sous-séquence commune) pour afficher les changements
// d'un fichier avant de l'envoyer sur GitHub.

export type DiffLine = { kind: "same" | "add" | "del"; text: string; oldNo?: number; newNo?: number };

/** Au-delà, le calcul exact serait trop coûteux : on se contente des statistiques. */
const MAX_CELLS = 4_000_000;

export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = before.split("\n");
  const b = after.split("\n");
  // Préfixe et suffixe communs : réduit fortement le travail pour une petite modification.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) return null;
  // Table LCS sur la partie centrale.
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  const L = (i: number, j: number) => lcs[i * w + j] ?? 0;
  const A = (k: number) => a[k] ?? "";
  const B = (k: number) => b[k] ?? "";
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        a[start + i] === b[start + j] ? L(i + 1, j + 1) + 1 : Math.max(L(i + 1, j), L(i, j + 1));
    }
  }
  const out: DiffLine[] = [];
  for (let k = 0; k < start; k++) out.push({ kind: "same", text: A(k), oldNo: k + 1, newNo: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      out.push({ kind: "same", text: A(start + i), oldNo: start + i + 1, newNo: start + j + 1 });
      i++;
      j++;
    } else if (i < n && (j >= m || L(i + 1, j) >= L(i, j + 1))) {
      // Suppressions avant ajouts, comme dans un diff git.
      out.push({ kind: "del", text: A(start + i), oldNo: start + i + 1 });
      i++;
    } else {
      out.push({ kind: "add", text: B(start + j), newNo: start + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < a.length - endA; k++) {
    out.push({ kind: "same", text: A(endA + k), oldNo: endA + k + 1, newNo: endB + k + 1 });
  }
  return out;
}

export function diffStats(lines: DiffLine[] | null, before: string, after: string): { added: number; removed: number } {
  if (!lines) {
    const a = before.split("\n").length;
    const b = after.split("\n").length;
    return { added: Math.max(0, b - a), removed: Math.max(0, a - b) };
  }
  return {
    added: lines.filter((l) => l.kind === "add").length,
    removed: lines.filter((l) => l.kind === "del").length,
  };
}

/** Ne garde que les changements et `context` lignes autour (avec des séparateurs « … »). */
export function withContext(lines: DiffLine[], context = 3): (DiffLine | null)[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((l, idx) => {
    if (l.kind !== "same") for (let k = Math.max(0, idx - context); k <= Math.min(lines.length - 1, idx + context); k++) keep[k] = true;
  });
  const out: (DiffLine | null)[] = [];
  let skipped = false;
  lines.forEach((l, idx) => {
    if (keep[idx]) {
      if (skipped) out.push(null);
      skipped = false;
      out.push(l);
    } else skipped = true;
  });
  if (skipped && out.length > 0) out.push(null);
  return out;
}
