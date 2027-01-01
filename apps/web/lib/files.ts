/** Zerlegt einen Dateinamen in einen lesbaren Titel und die Art der Datei, etwa „PDF“ oder „Text“. */
export function fileParts(name: string): { title: string; type: string } {
  const match = /^(.+)\.([a-z0-9]{1,5})$/i.exec(name);
  if (!match) return { title: name, type: "" };
  // „MD“ sagt den meisten nichts. „Text“ heißt auf Deutsch und Englisch gleich.
  return { title: match[1], type: /^(md|txt)$/i.test(match[2]) ? "Text" : match[2].toUpperCase() };
}
