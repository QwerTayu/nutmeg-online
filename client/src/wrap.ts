// 大きさ fontPx の sans-serif で描いたときの、文の幅を測る関数。wrapText の measure に渡す。
export const measurer = (fontPx: number) => measurerOf(`${fontPx}px sans-serif`);

// font（CSS の font の書き方）で描いたときの、文の幅を測る関数。
export function measurerOf(font: string): (s: string) => number {
  const context = document.createElement("canvas").getContext("2d");
  if (context === null) throw new Error("文の幅を測る canvas が作れない");
  context.font = font;
  return (s) => context.measureText(s).width;
}

const WORDS = new Intl.Segmenter("ja", { granularity: "word" });
const GRAPHEMES = new Intl.Segmenter("ja", { granularity: "grapheme" });
// 行の頭に置かない字（閉じかっこと句読点）と、行の終わりに置かない字（開きかっこ）。
const NO_LINE_START = /^[、。，．,.!?！？)）」』】〕］｝〉》]+$/u;
const NO_LINE_END = /^[(（「『【〔［｛〈《]+$/u;

// 語の切れ目で分け、閉じかっこと句読点は前の語に、開きかっこは次の語に付ける。
function words(text: string): string[] {
  const joined: string[] = [];
  let opening = "";
  for (const { segment } of WORDS.segment(text)) {
    if (NO_LINE_END.test(segment)) {
      opening += segment;
    } else if (opening === "" && joined.length > 0 && NO_LINE_START.test(segment)) {
      joined[joined.length - 1] += segment;
    } else {
      joined.push(opening + segment);
      opening = "";
    }
  }
  if (opening !== "") joined.push(opening);
  return joined;
}

// 吹き出しやモニターの文を、幅 width に収まる行に分ける。語の切れ目（日本語は辞書で区切った語）で折り返し、
// 1 語で width を超えるときだけ、字の切れ目で折る。かっこと句読点は、語に付けて折る。絵文字の途中では切らない。
// 行の端の空白は落とす。
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  const breakLine = () => {
    if (line.trim() !== "") lines.push(line.trimEnd());
    line = "";
  };
  for (const segment of words(text)) {
    if (measure(line + segment) <= width) {
      line += segment;
      continue;
    }
    breakLine();
    const word = segment.trimStart();
    if (measure(word) <= width) {
      line = word;
      continue;
    }
    for (const { segment: char } of GRAPHEMES.segment(word)) {
      if (line !== "" && measure(line + char) > width) breakLine();
      line += char;
    }
  }
  breakLine();
  return lines;
}
