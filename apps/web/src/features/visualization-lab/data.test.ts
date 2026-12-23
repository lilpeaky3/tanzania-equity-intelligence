import {describe,expect,it} from "vitest";
import {allocation,allocationTotal,correlation,correlationLabels,createFrontier,heatmapData,scatterData,SYNTHETIC_NOTICE} from "./data";
describe("visualization lab synthetic dataset",()=>{
 it("labels the data synthetic and allocates exactly 100 percent",()=>{expect(SYNTHETIC_NOTICE).toContain("not DSE market data");expect(allocationTotal()).toBe(100);});
 it("generates deterministic frontier samples with fully invested weights",()=>{const points=createFrontier(48);expect(points).toEqual(createFrontier(48));expect(points).toHaveLength(48);points.forEach(p=>{expect(p.risk).toBeGreaterThan(0);expect(p.weights.reduce((a,b)=>a+b,0)).toBeCloseTo(1,2);});});
 it("produces a symmetric, bounded correlation heatmap",()=>{expect(heatmapData()).toHaveLength(correlationLabels.length**2);correlation.forEach((row,y)=>row.forEach((v,x)=>{expect(v).toBe(correlation[x][y]);expect(v).toBeGreaterThanOrEqual(-1);expect(v).toBeLessThanOrEqual(1);}));});
 it("provides finite 3D scatter coordinates",()=>{expect(scatterData().length).toBeGreaterThan(10);expect(scatterData().flat().every(Number.isFinite)).toBe(true);});
});
