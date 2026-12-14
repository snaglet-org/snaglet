/** Read visible level-two sections, without counting commented instructions or fenced examples. */
export function prSections(body) {
  const sections = [];
  let current;
  let fence;
  let inComment = false;
  for (let line of (body ?? '').split(/\r\n?|\n/)) {
    if (fence) {
      const closing = /^ {0,3}(`+|~+)\s*$/.exec(line)?.[1];
      if (closing?.startsWith(fence)) fence = undefined;
      continue;
    }
    if (!inComment && (fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1])) continue;
    if (inComment) {
      const end = line.indexOf('-->');
      if (end === -1) continue;
      line = line.slice(end + 3);
      inComment = false;
    }
    line = line.replace(/<!--.*?-->/g, '');
    const start = line.indexOf('<!--');
    if (start !== -1) {
      line = line.slice(0, start);
      inComment = true;
    }
    const heading = /^##[ \t]+(.+?)\s*$/.exec(line);
    if (heading) {
      current = { name: heading[1], lines: [] };
      sections.push(current);
    } else if (/^#[ \t]/.test(line)) current = undefined;
    else current?.lines.push(line);
  }
  return sections;
}
