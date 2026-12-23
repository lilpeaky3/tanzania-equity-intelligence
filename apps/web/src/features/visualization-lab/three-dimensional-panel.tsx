"use client";
import {useEffect,useRef,useState} from "react";
import type {EChartsType} from "echarts";
import {allocation,createFrontier,scatterData} from "./data";
const frontier=createFrontier();
export default function ThreeDimensionalPanel(){
 const a=useRef<HTMLDivElement>(null),s=useRef<HTMLDivElement>(null),f=useRef<HTMLDivElement>(null);
 const [playing,setPlaying]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{let active=true,timer:ReturnType<typeof setInterval>|undefined,index=0;const charts:EChartsType[]=[];
  async function mount(){const echarts=await import("echarts");await import("echarts-gl");if(!active)return;
   const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
   const ac=a.current?echarts.init(a.current):undefined,sc=s.current?echarts.init(s.current):undefined,fc=f.current?echarts.init(f.current):undefined;
   [ac,sc,fc].forEach(c=>{if(c)charts.push(c);});
   ac?.setOption({tooltip:{},visualMap:{show:false,min:0,max:35,inRange:{color:["#b9ded5","#087f68","#164c79"]}},xAxis3D:{type:"category",data:["Model portfolio"]},yAxis3D:{type:"category",data:allocation.map(x=>x.name)},zAxis3D:{type:"value",name:"Weight (%)"},grid3D:{boxWidth:100,boxDepth:105,viewControl:{autoRotate:!reduced,autoRotateSpeed:5},light:{main:{intensity:1.1},ambient:{intensity:.55}}},series:[{type:"bar3D",data:allocation.map((x,i)=>[0,i,x.value]),shading:"lambert",label:{show:false}}]});
   sc?.setOption({tooltip:{},xAxis3D:{type:"value",name:"Risk (%)"},yAxis3D:{type:"value",name:"Return (%)"},zAxis3D:{type:"value",name:"Risk-adjusted score"},grid3D:{viewControl:{autoRotate:!reduced,autoRotateSpeed:4},light:{main:{intensity:1.1},ambient:{intensity:.5}}},series:[{type:"scatter3D",data:scatterData(),symbolSize:9,itemStyle:{color:"#087f68",opacity:.82}}]});
   const coords=frontier.map((p,i)=>[p.risk,p.expectedReturn,p.sharpe*10+i*.02]);
   fc?.setOption({tooltip:{},xAxis3D:{type:"value",name:"Volatility (%)"},yAxis3D:{type:"value",name:"Expected return (%)"},zAxis3D:{type:"value",name:"Diversification score"},grid3D:{viewControl:{autoRotate:false},light:{main:{intensity:1.2},ambient:{intensity:.55}}},series:[{type:"line3D",data:coords,lineStyle:{width:4,color:"#2476a8",opacity:.9}},{type:"scatter3D",data:coords,symbolSize:5,itemStyle:{color:"#087f68",opacity:.72}},{type:"scatter3D",data:[coords[0]],symbolSize:16,itemStyle:{color:"#d5a443"}}]});
   const resize=()=>charts.forEach(c=>c.resize());window.addEventListener("resize",resize);setReady(true);
   if(playing&&!reduced&&fc)timer=setInterval(()=>{index=(index+1)%coords.length;fc.setOption({series:[{},{},{data:[coords[index]]}]});},1100);
   return ()=>window.removeEventListener("resize",resize);
  }
  let cleanup:(()=>void)|undefined;void mount().then(fn=>{cleanup=fn;});
  return ()=>{active=false;if(timer)clearInterval(timer);cleanup?.();charts.forEach(c=>c.dispose());};
 },[playing]);
 return <section className="tei-viz-3d" aria-labelledby="tei-viz-3d-title"><div className="tei-viz-section-head"><div><p className="tei-viz-kicker">WEBGL · LAZY LOADED</p><h2 id="tei-viz-3d-title">Explore the portfolio in three dimensions</h2></div><button className="tei-viz-action" type="button" disabled={!ready} aria-pressed={playing} onClick={()=>setPlaying(v=>!v)}>{playing?"Pause frontier":"Animate frontier"}</button></div>
  <p className="tei-viz-muted">Drag to orbit and scroll to zoom. Reduced-motion preferences disable auto-rotation and animation.</p>
  <div className="tei-viz-grid tei-viz-grid-3d"><article className="tei-viz-card"><h3>Allocation landscape · 3D bar</h3><div ref={a} className="tei-viz-chart tei-viz-chart-3d" role="img" aria-label="Three-dimensional synthetic portfolio allocation by asset class"/></article><article className="tei-viz-card"><h3>Risk-return cloud · 3D scatter</h3><div ref={s} className="tei-viz-chart tei-viz-chart-3d" role="img" aria-label="Three-dimensional synthetic risk return scatter plot"/></article><article className="tei-viz-card tei-viz-card-wide"><h3>Efficient frontier · animated 3D line</h3><div ref={f} className="tei-viz-chart tei-viz-chart-frontier" role="img" aria-label="Animated illustrative three-dimensional efficient frontier"/></article></div>
  <p className="tei-viz-muted">The frontier is a seeded illustration, not an optimiser output or investment recommendation.</p></section>;
}
