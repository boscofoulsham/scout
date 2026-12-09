// Applies a unified diff to a text. scout tune proposes its change as a diff; this turns an approved diff into the new file.
// It is strict on purpose: if any context line differs from the file, nothing is written.

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatchError";
  }
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function applyUnifiedDiff(original: string, diff: string): string {
  const source = original.split("\n");
  const patch = diff.split("\n");
  if (patch.at(-1) === "") patch.pop(); // the newline that ends the last line
  const result: string[] = [];
  let at = 0; // next source line (0-based) not yet copied
  let i = 0;
  while (i < patch.length && !HUNK_HEADER.test(patch[i] as string)) i++;
  if (i === patch.length) throw new PatchError("the diff has no hunks");

  while (i < patch.length) {
    const header = HUNK_HEADER.exec(patch[i] as string);
    if (!header) {
      if ((patch[i] as string).trim() === "" || (patch[i] as string).startsWith("\\")) {
        i++;
        continue;
      }
      throw new PatchError(`unexpected line in diff: ${patch[i]}`);
    }
    i++;
    const oldStart = Number(header[1]);
    let oldLeft = header[2] === undefined ? 1 : Number(header[2]);
    let newLeft = header[4] === undefined ? 1 : Number(header[4]);
    const start = oldLeft === 0 ? oldStart : oldStart - 1;
    if (start < at || start > source.length) throw new PatchError(`hunk at line ${oldStart} is out of order or past the end of the file`);
    result.push(...source.slice(at, start));
    at = start;

    while ((oldLeft > 0 || newLeft > 0) && i < patch.length) {
      const line = patch[i] as string;
      i++;
      if (line.startsWith("\\")) continue; // "\ No newline at end of file"
      const mark = line[0] ?? " ";
      const text = line.slice(1);
      if (mark === "+") {
        result.push(text);
        newLeft--;
        continue;
      }
      if (mark !== " " && mark !== "-") throw new PatchError(`unexpected line in diff: ${line}`);
      if (source[at] !== text) throw new PatchError(`the file no longer matches the diff at line ${at + 1}; run scout tune again`);
      if (mark === " ") {
        result.push(text);
        newLeft--;
      }
      oldLeft--;
      at++;
    }
    if (oldLeft !== 0 || newLeft !== 0) throw new PatchError("the diff ended inside a hunk");
  }
  result.push(...source.slice(at));
  return result.join("\n");
}
