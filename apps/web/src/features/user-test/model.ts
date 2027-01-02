/**
 * A short usability test: five tasks with checkable answers, then the ten-question
 * System Usability Scale (Brooke, 1996). Nothing here identifies the person.
 */
import { homeDataset } from "@/features/market-data/home-dataset";
import { ENGINE_SOURCE, MARKET_SOURCE, market, shareProfile } from "@/features/market-data/market-data";
import { companyCheck, marketMap } from "@/features/investor-tools/model";

export interface Task { id: string; href: string; en: string; sw: string; right: (answer: string) => boolean; choices?: { value: string; en: string; sw: string }[] }

const number = (answer: string) => Number(answer.replace(/[^\d.]/g, ""));
const same = (answer: string, expected: number) => answer.trim() !== "" && number(answer) === expected;

// Answers come from the market feed, so they are worked out when they are needed.
const isBiggest = (answer: string) => {
  const { ticker, name } = shareProfile(marketMap("1 month")[0].ticker);
  const text = answer.trim().toLowerCase();
  return [ticker, name].some((word) => text.includes(word.toLowerCase()));
};
const nmbScore = () => companyCheck("NMB")?.reduce((sum, area) => sum + area.score, 0);
/** A 364-day bill at 94 per 100, after 10% tax, on a 365-day year. */
const billYield = ((100 - 94) * 0.9 / 94) * (365 / 364) * 100;

export const TASKS: readonly Task[] = [
  { id: "breadth", href: "/", en: "On the home page, how many shares went up in the latest session?", sw: "Kwenye ukurasa wa mwanzo, hisa ngapi zilipanda siku ya mwisho?", right: (answer) => same(answer, homeDataset(market()).breadth.adv) },
  { id: "map", href: "/investor-tools", en: "In Investor Tools, which company has the biggest tile on the market map?", sw: "Kwenye Zana za mwekezaji, kampuni gani ina kigae kikubwa zaidi kwenye ramani ya soko?", right: (answer) => isBiggest(answer) },
  { id: "check", href: "/investor-tools", en: "In Company check, how many of the 15 rules does NMB Bank pass?", sw: "Kwenye Pima kampuni, NMB Bank imefaulu kanuni ngapi kati ya 15?", right: (answer) => answer.trim() !== "" && number(answer.split(/\/|of|kati/i)[0]) === nmbScore() },
  { id: "bill", href: "/treasury-calculator", en: "In the Treasury calculator, calculate the 364-day bill at a price of 94. What is the yield after tax?", sw: "Kwenye Kikokotoo cha dhamana, hesabu dhamana ya siku 364 kwa bei ya 94. Mapato baada ya kodi ni asilimia ngapi?", right: (answer) => answer.trim() !== "" && Math.abs(number(answer) - billYield) < 0.011 },
  { id: "data", href: "/investor-tools", en: "Where do the share prices on TEI come from?", sw: "Bei za hisa kwenye TEI zinatoka wapi?", right: (answer) => answer === (MARKET_SOURCE === ENGINE_SOURCE ? "engine" : "dse"),
    choices: [{ value: "dse", en: "The stock exchange, DSE", sw: "Soko la hisa, DSE" }, { value: "engine", en: "The TEI market engine", sw: "TEI market engine" }, { value: "unsure", en: "I could not tell", sw: "Sikuweza kujua" }] },
];

export const STATEMENTS: readonly { en: string; sw: string }[] = [
  { en: "I think that I would like to use TEI often.", sw: "Nadhani ningependa kutumia TEI mara kwa mara." },
  { en: "I found TEI more complicated than it needs to be.", sw: "Niliona TEI ni ngumu kuliko inavyohitajika." },
  { en: "I thought TEI was easy to use.", sw: "Niliona TEI ni rahisi kutumia." },
  { en: "I think I would need help from a technical person to use TEI.", sw: "Nadhani ningehitaji msaada wa mtaalamu ili kutumia TEI." },
  { en: "I found the different parts of TEI worked well together.", sw: "Niliona sehemu mbalimbali za TEI zinafanya kazi vizuri pamoja." },
  { en: "I thought there was too much inconsistency in TEI.", sw: "Niliona kuna kutofautiana kwingi ndani ya TEI." },
  { en: "I think most people would learn to use TEI quickly.", sw: "Nadhani watu wengi wangejifunza kutumia TEI haraka." },
  { en: "I found TEI awkward to use.", sw: "Niliona TEI inasumbua kutumia." },
  { en: "I felt confident using TEI.", sw: "Nilijiamini nilipokuwa natumia TEI." },
  { en: "I needed to learn a lot before I could get going with TEI.", sw: "Nilihitaji kujifunza mengi kabla ya kuanza kutumia TEI." },
];

/** Standard SUS scoring, 0 to 100. Odd statements are positive, even ones negative. */
export function susScore(answers: readonly number[]): number | null {
  if (answers.length !== 10 || answers.some((answer) => !Number.isInteger(answer) || answer < 1 || answer > 5)) return null;
  return answers.reduce((sum, answer, index) => sum + (index % 2 ? 5 - answer : answer - 1), 0) * 2.5;
}

export const ROLES = ["student", "investor", "teacher", "other"] as const;
export type Role = (typeof ROLES)[number];
export interface Result { date: string; role: Role; language: "en" | "sw"; tasks: boolean[]; sus: number[]; score: number }

const PREFIX = "TEI1";

/** One line that a tester can send by message, for example TEI1|2027-01-05|student|sw|11101|4242424242 */
export function encodeResult(result: Omit<Result, "score">): string {
  return [PREFIX, result.date, result.role, result.language, result.tasks.map((done) => (done ? 1 : 0)).join(""), result.sus.join("")].join("|");
}

export function decodeResults(text: string): Result[] {
  const seen = new Set<string>();
  return [...text.matchAll(/TEI1\|(\d{4}-\d{2}-\d{2})\|([a-z]+)\|(en|sw)\|([01]{5})\|([1-5]{10})(?!\d)/g)].flatMap((match) => {
    const role = match[2] as Role;
    if (!ROLES.includes(role) || seen.has(match[0])) return [];
    seen.add(match[0]);
    const sus = [...match[5]].map(Number);
    return [{ date: match[1], role, language: match[3] as "en" | "sw", tasks: [...match[4]].map((digit) => digit === "1"), sus, score: susScore(sus)! }];
  });
}

export function summarise(results: readonly Result[]) {
  if (!results.length) return null;
  const share = (count: number) => count / results.length;
  return {
    people: results.length,
    averageScore: results.reduce((sum, result) => sum + result.score, 0) / results.length,
    taskSuccess: TASKS.map((_, index) => share(results.filter((result) => result.tasks[index]).length)),
  };
}

export function resultsCsv(results: readonly Result[]): string {
  const head = ["date", "role", "language", ...TASKS.map((task) => `task_${task.id}`), ...STATEMENTS.map((_, index) => `sus_${index + 1}`), "sus_score"];
  return [head, ...results.map((result) => [result.date, result.role, result.language, ...result.tasks.map((done) => (done ? 1 : 0)), ...result.sus, result.score])].map((row) => row.join(",")).join("\n");
}
