export function figureSection(
  name: string,
  caption: string,
  custom: boolean,
  codes: string[],
) {
  if (name === "report:distribution") return 0;
  if (name === "report:comparison") return codes.length + 4;
  if (name === "report:summary") return 1;
  if (name.startsWith("report:outcome:")) {
    const index = codes.indexOf(name.slice("report:outcome:".length));
    return index < 0 ? -1 : index + 2;
  }
  // Earlier drafts only have Word captions. Never shift figures over missing objectives.
  const label = caption.replace(/\s/g, "").replace(/^图\d+[.、：:]?/u, "");
  if (/成绩.*分布/u.test(label)) return 0;
  const match = /课程目标(\d+(?:\.\d+)?)/u.exec(label);
  if (match) {
    const index = custom
      ? codes.findIndex((code) => code.match(/\d+(?:\.\d+)?/)?.[0] === match[1])
      : Number(match[1]) - 1;
    return Number.isInteger(index) && index >= 0 && index < codes.length
      ? index + 2
      : -1;
  }
  return /课程目标.*达成/u.test(label) ? 1 : -1;
}
