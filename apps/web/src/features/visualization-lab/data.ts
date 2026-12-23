export const SYNTHETIC_NOTICE = "Synthetic demonstration only — not DSE market data, investment advice, or actual securities.";
export const allocation = [{name:"Equities",value:34,color:"#087f68"},{name:"Government bonds",value:26,color:"#2476a8"},{name:"Corporate bonds",value:15,color:"#58a6a6"},{name:"Cash",value:12,color:"#d5a443"},{name:"Real assets",value:8,color:"#7b8da6"},{name:"Alternatives",value:5,color:"#9b83bd"}];
export const periods=["Q1","Q2","Q3","Q4","Q5","Q6","Q7","Q8"];
export const income=[4.2,5.1,4.8,6.4,6.1,7.2,7.8,8.4], growth=[3.1,4.4,5.2,5.8,6.4,6.9,7.3,8.1];
export const treemap=[{name:"Equity sleeve",value:34,children:[{name:"Large cap",value:20},{name:"Mid cap",value:9},{name:"Small cap",value:5}]},{name:"Fixed income",value:41,children:[{name:"Sovereign",value:26},{name:"Corporate",value:15}]},{name:"Liquidity",value:12,children:[{name:"Cash",value:12}]},{name:"Other",value:13,children:[{name:"Real assets",value:8},{name:"Alternatives",value:5}]}];
export const correlationLabels=["Equity A","Equity B","Bond A","Bond B","Cash"];
export const correlation=[[1,.72,-.18,-.08,.02],[.72,1,-.12,-.04,.01],[-.18,-.12,1,.64,.16],[-.08,-.04,.64,1,.12],[.02,.01,.16,.12,1]];
export function heatmapData():[number,number,number][]{return correlation.flatMap((row,y)=>row.map((v,x)=>[x,y,v] as [number,number,number]));}
export type FrontierPoint={risk:number;expectedReturn:number;sharpe:number;weights:[number,number,number]};
export function createFrontier(count=72):FrontierPoint[]{return Array.from({length:count},(_,i)=>{const t=i/Math.max(1,count-1),risk=4+t*19,expectedReturn=3.2+.72*risk-.018*risk*risk+Math.sin(i*1.7)*.28,a=Math.round((.65-t*.42)*100)/100,b=Math.round((.2+t*.32)*100)/100;return {risk,expectedReturn,sharpe:expectedReturn/risk,weights:[a,b,Math.round((1-a-b)*100)/100]};});}
export function scatterData(){return createFrontier(36).map(p=>[+p.risk.toFixed(2),+p.expectedReturn.toFixed(2),+(p.sharpe*100).toFixed(2)]);}
export function allocationTotal(){return allocation.reduce((sum,item)=>sum+item.value,0);}
