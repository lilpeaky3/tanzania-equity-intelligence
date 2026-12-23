"use client";
import dynamic from "next/dynamic";
import {useMemo,useState} from "react";
import type {EChartsOption} from "echarts";
import {ChartCanvas} from "./chart-canvas";
import {allocation,allocationTotal,correlationLabels,heatmapData,income,growth,periods,treemap,SYNTHETIC_NOTICE} from "./data";
import "./visualization-lab.css";
const ThreeD=dynamic(()=>import("./three-dimensional-panel"),{ssr:false,loading:()=> <p className="tei-viz-muted" role="status">Loading WebGL scenes…</p>});
function Card({title,kicker,option,label,wide=false}:{title:string;kicker:string;option:EChartsOption;label:string;wide?:boolean}){
 return <article className={"tei-viz-card"+(wide?" tei-viz-card-wide":"")}><div className="tei-viz-card-head"><div><p className="tei-viz-kicker">{kicker}</p><h3>{title}</h3></div><span>Interactive</span></div><ChartCanvas option={option} label={label}/></article>;
}
export function VisualizationLab(){
 const [mode,setMode]=useState<"bar"|"line">("bar"),[labels,setLabels]=useState(true),[show3D,setShow3D]=useState(false);
 const options=useMemo(()=>{
  const common={color:allocation.map(x=>x.color),textStyle:{color:"#24434b",fontFamily:"Inter,system-ui,sans-serif"},tooltip:{trigger:"item" as const,confine:true}};
  const pie:EChartsOption={...common,tooltip:{trigger:"item",formatter:"{b}: {c}%"},series:[{type:"pie",radius:"68%",center:["50%","48%"],label:{show:labels,formatter:"{b}\n{d}%"},data:allocation.map(x=>({name:x.name,value:x.value,itemStyle:{color:x.color}}))}]};
  const donut:EChartsOption={...common,graphic:[{type:"text",left:"center",top:"44%",style:{text:"100%\nDEMO MIX",textAlign:"center",fill:"#24434b",fontSize:13,fontWeight:700,lineHeight:19}}],series:[{type:"pie",radius:["53%","78%"],center:["50%","47%"],label:{show:labels,formatter:"{b} {d}%"},data:allocation.map(x=>({name:x.name,value:x.value,itemStyle:{color:x.color}}))}]};
  const trend:EChartsOption={...common,tooltip:{trigger:"axis"},legend:{bottom:0},grid:{left:44,right:16,top:22,bottom:44},xAxis:{type:"category",data:periods,axisLabel:{color:"#668087"}},yAxis:{type:"value",name:"Illustrative %",axisLabel:{color:"#668087"},splitLine:{lineStyle:{color:"#edf2f2"}}},series:mode==="bar"?[{name:"Income",type:"bar",data:income,itemStyle:{borderRadius:[5,5,0,0]}},{name:"Growth",type:"bar",data:growth,itemStyle:{borderRadius:[5,5,0,0]}}]:[{name:"Income",type:"line",smooth:true,symbolSize:8,data:income,areaStyle:{opacity:.08}},{name:"Growth",type:"line",smooth:true,symbolSize:8,data:growth}]};
  const tree:EChartsOption={...common,series:[{type:"treemap",data:treemap,roam:false,breadcrumb:{show:true},label:{show:true,formatter:"{b}"},upperLabel:{show:true,height:24},itemStyle:{borderColor:"#fff",borderWidth:3,gapWidth:3}}]};
  const heat:EChartsOption={...common,tooltip:{position:"top",formatter:"{b}: {c}"},grid:{left:88,right:16,top:16,bottom:56},xAxis:{type:"category",data:correlationLabels,axisLabel:{rotate:20,color:"#668087"}},yAxis:{type:"category",data:correlationLabels,axisLabel:{color:"#668087"}},visualMap:{min:-1,max:1,calculable:true,orient:"horizontal",left:"center",bottom:4,inRange:{color:["#2476a8","#f7faf9","#087f68"]}},series:[{type:"heatmap",data:heatmapData(),label:{show:true,color:"#24434b",formatter:(p:{value:number[]})=>p.value[2].toFixed(2)}}]};
  return {pie,donut,trend,tree,heat};
 },[mode,labels]);
 return <main className="tei-viz-shell"><header className="tei-viz-hero"><div><p className="tei-viz-kicker">TEI · EXPERIMENTAL WORKSPACE</p><h1>Financial Visualization Laboratory</h1><p>Explore a richer visual language for portfolio construction, market structure and financial research.</p></div><div className="tei-viz-mark" aria-hidden="true"><b>TEI</b><small>VISUAL LAB</small></div></header>
  <aside className="tei-viz-notice" role="note"><strong>Synthetic demonstration data</strong><span>{SYNTHETIC_NOTICE}</span></aside>
  <section className="tei-viz-metrics" aria-label="Laboratory overview"><div><span>Allocation total</span><b>{allocationTotal()}%</b><small>synthetic weights</small></div><div><span>2D chart families</span><b>05</b><small>interactive</small></div><div><span>3D scenes</span><b>03</b><small>on-demand WebGL</small></div><div><span>Correlation grid</span><b>5 × 5</b><small>illustrative coefficients</small></div></section>
  <section className="tei-viz-section" aria-labelledby="tei-viz-2d-title"><div className="tei-viz-section-head"><div><p className="tei-viz-kicker">CANVAS · INTERACTIVE</p><h2 id="tei-viz-2d-title">Core financial chart patterns</h2></div><label className="tei-viz-toggle"><input type="checkbox" checked={labels} onChange={e=>setLabels(e.target.checked)}/> Show chart labels</label></div>
   <div className="tei-viz-grid"><Card title="Portfolio allocation" kicker="01 · PIE" option={options.pie} label="Interactive pie chart of synthetic asset allocation"/><Card title="Portfolio composition" kicker="02 · DONUT" option={options.donut} label="Interactive donut chart of synthetic asset allocation"/>
    <article className="tei-viz-card"><div className="tei-viz-card-head"><div><p className="tei-viz-kicker">03 · TIME SERIES</p><h3>Performance through the cycle</h3></div><div className="tei-viz-segment"><button type="button" aria-pressed={mode==="bar"} onClick={()=>setMode("bar")}>Bars</button><button type="button" aria-pressed={mode==="line"} onClick={()=>setMode("line")}>Lines</button></div></div><ChartCanvas option={options.trend} label={"Interactive synthetic quarterly "+mode+" chart"}/></article>
    <Card title="Portfolio structure" kicker="04 · TREEMAP" option={options.tree} label="Interactive treemap of synthetic portfolio sleeves"/><Card title="Cross-asset relationships" kicker="05 · HEATMAP" option={options.heat} label="Interactive synthetic correlation heatmap" wide/>
   </div></section>
  <section className="tei-viz-section"><div className="tei-viz-section-head"><div><p className="tei-viz-kicker">WEBGL · ON DEMAND</p><h2>Move beyond the flat chart</h2><p className="tei-viz-muted">Three-dimensional scenes load only when requested, protecting the initial page payload.</p></div><button className="tei-viz-action" type="button" aria-expanded={show3D} onClick={()=>setShow3D(v=>!v)}>{show3D?"Hide 3D laboratory":"Launch 3D laboratory"}</button></div>
   {show3D?<ThreeD/>:<div className="tei-viz-teaser"><span aria-hidden="true">◇</span><div><strong>WebGL scenes are not loaded yet</strong><p>Launch the 3D laboratory to explore allocation, risk-return space and an animated efficient frontier.</p></div></div>}
  </section><footer className="tei-viz-footer"><span>TEI Visualization Laboratory</span><span>Isolated demo · synthetic data · existing modules untouched</span></footer></main>;
}
