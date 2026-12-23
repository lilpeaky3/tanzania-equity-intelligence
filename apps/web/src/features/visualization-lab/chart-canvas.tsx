"use client";
import {useEffect,useRef} from "react";
import type {EChartsOption,EChartsType} from "echarts";
export function ChartCanvas({option,label}:{option:EChartsOption;label:string}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{let active=true,chart:EChartsType|undefined,observer:ResizeObserver|undefined;
  void import("echarts").then(({init})=>{if(!active||!ref.current)return;const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;chart=init(ref.current,undefined,{renderer:"canvas"});chart.setOption({...option,animation:!reduced,animationDuration:reduced?0:800});observer=new ResizeObserver(()=>chart&&chart.resize());observer.observe(ref.current);});
  return ()=>{active=false;observer?.disconnect();chart?.dispose();};
 },[option]);
 return <div ref={ref} className="tei-viz-chart" role="img" aria-label={label}/>;
}
