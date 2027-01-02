import { describe, expect, it } from "vitest";
import { companyCheck, marketMap } from "@/features/investor-tools/model";
import { homeDataset } from "@/features/market-data/home-dataset";
import { market } from "@/features/market-data/market-data";
import { decodeResults, encodeResult, resultsCsv, STATEMENTS, summarise, susScore, TASKS } from "./model";

describe("usability score", () => {
  it("follows the published SUS scoring", () => {
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100);
    expect(susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0);
    expect(susScore(Array(10).fill(3))).toBe(50);
    expect(susScore([4, 2, 4, 2, 4, 2, 4, 2, 4, 2])).toBe(75);
    expect(susScore([5, 1])).toBeNull();
    expect(STATEMENTS).toHaveLength(10);
  });
});

describe("tasks", () => {
  const data = homeDataset(market());
  const score = companyCheck("NMB")!.reduce((sum, area) => sum + area.score, 0);
  const answer = (id: string, text: string) => TASKS.find((task) => task.id === id)!.right(text);
  it("accepts the right answers as people type them", () => {
    expect(answer("breadth", String(data.breadth.adv))).toBe(true);
    expect(answer("map", ` ${marketMap("1 month")[0].ticker.toLowerCase()} `)).toBe(true);
    expect(answer("check", `${score} of 15`)).toBe(true);
    expect(answer("check", `${score}/15`)).toBe(true);
    expect(answer("bill", "5.76%")).toBe(true);
    expect(answer("data", "engine")).toBe(true);
  });
  it("rejects wrong or empty answers", () => {
    for (const task of TASKS) expect(task.right("")).toBe(false);
    expect(answer("bill", "6.4")).toBe(false);
    expect(answer("data", "dse")).toBe(false);
  });
});

describe("collecting results", () => {
  const line = encodeResult({ date: "2027-01-05", role: "student", language: "sw", tasks: [true, true, false, true, true], sus: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2] });
  it("reads results out of a chat, once each", () => {
    const results = decodeResults(`Habari! ${line}\nok ${line} asante\nTEI1|2027-01-06|investor|en|11111|5151515151`);
    expect(results).toHaveLength(2);
    expect(summarise(results)).toMatchObject({ people: 2, averageScore: 87.5, taskSuccess: [1, 1, 0.5, 1, 1] });
    expect(resultsCsv(results).split("\n")[1]).toBe("2027-01-05,student,sw,1,1,0,1,1,4,2,4,2,4,2,4,2,4,2,75");
  });
  it("ignores broken lines", () => {
    expect(decodeResults("TEI1|2027-01-05|student|sw|111|42")).toEqual([]);
    expect(summarise([])).toBeNull();
  });
});
