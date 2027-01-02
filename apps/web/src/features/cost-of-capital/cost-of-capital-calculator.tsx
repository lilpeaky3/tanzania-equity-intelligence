"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Calculator, Download, Info, RotateCcw, ShieldCheck } from "lucide-react";
import "./cost-of-capital.css";
import {
  getSpreadsheetValue,
  normalizeSpreadsheetHeader,
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import { SpreadsheetImport } from "@/components/spreadsheet-import-component";

type Inputs = {
  riskFree: string; beta: string; erp: string; countryPremium: string;
  debtWeight: string; equityWeight: string; preTaxDebt: string;
  taxRate: string; debtBeta: string; unleveredBeta: string;
  targetDebt: string; targetEquity: string;
};
type ValidationCheck = { label: string; status: "passed" | "warning" | "failed"; detail: string };
type Outputs = {
  costEquity: number; costDebtAfterTax: number; wacc: number; releveredBeta: number;
  unleveredBeta: number; equityWeight: number; debtWeight: number;
  capm: number; countryAdjusted: number; totalPremium: number;
};
const initial: Inputs = {
  riskFree:"11.75", beta:"0.95", erp:"6.78", countryPremium:"0",
  debtWeight:"20", equityWeight:"80", preTaxDebt:"14", taxRate:"30",
  debtBeta:"0", unleveredBeta:"", targetDebt:"20", targetEquity:"80",
};
const parse = (value:string,label:string,min=-100,max=200) => {
  const n=Number(value);
  if(!Number.isFinite(n)||n<min||n>max) throw new Error(label+" must be between "+min+" and "+max+".");
  return n;
};
const pct=(n:number)=> (n*100).toFixed(2)+"%";
const fmt=(n:number)=>n.toFixed(3);
function compute(v:Inputs):Outputs {
  const rf=parse(v.riskFree,"Risk-free rate")/100;
  const beta=parse(v.beta,"Levered beta",-10,10);
  const erp=parse(v.erp,"Equity risk premium",0,100)/100;
  const crp=parse(v.countryPremium,"Country risk premium",0,100)/100;
  const wd=parse(v.debtWeight,"Debt weight",0,100)/100;
  const we=parse(v.equityWeight,"Equity weight",0,100)/100;
  const kd=parse(v.preTaxDebt,"Pre-tax cost of debt",-10,100)/100;
  const tax=parse(v.taxRate,"Tax rate",0,100)/100;
  const sum=wd+we;
  if(Math.abs(sum-1)>0.000001) throw new Error("Capital structure weights must total exactly 100%.");
  const ke=rf+beta*erp+crp;
  const kdAfter=kd*(1-tax);
  const wacc=we*ke+wd*kdAfter;
  const targetD=parse(v.targetDebt,"Target debt weight",0,100)/100;
  const targetE=parse(v.targetEquity,"Target equity weight",0,100)/100;
  if(Math.abs(targetD+targetE-1)>0.000001) throw new Error("Target capital structure weights must total exactly 100%.");
  const unleveredInput=v.unleveredBeta.trim()===""?null:parse(v.unleveredBeta,"Unlevered beta",-10,10);
  const debtBeta=parse(v.debtBeta,"Debt beta",-10,10);
  if(unleveredInput===null && we===0) throw new Error("Enter an unlevered beta when current equity weight is zero.");
  if(targetE===0) throw new Error("Target equity weight must be greater than zero to calculate target levered beta.");
  const bu=unleveredInput??((beta+debtBeta*(1-tax)*(wd/we))/(1+(1-tax)*(wd/we)));
  const relevered=bu+(bu-debtBeta)*(1-tax)*(targetD/targetE);
  return {costEquity:ke,costDebtAfterTax:kdAfter,wacc,releveredBeta:relevered,unleveredBeta:bu,equityWeight:we,debtWeight:wd,capm:rf+beta*erp,countryAdjusted:ke,totalPremium:beta*erp+crp};
}
function Field({label,value,onChange,help,unit="%",disabled=false}:{label:string;value:string;onChange:(v:string)=>void;help:string;unit?:string;disabled?:boolean}){
 return <label className="cc-field"><span>{label}</span><div className="cc-input-wrap"><input type="number" step="0.01" value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}/><i>{unit}</i></div><small>{help}</small></label>;
}
function Output({label,value,help,featured=false}:{label:string;value:string;help:string;featured?:boolean}){
 return <article className={featured?"cc-output featured":"cc-output"}><span>{label}</span><strong>{value}</strong><small>{help}</small></article>;
}
export function CostOfCapitalCalculator(){
 const [v,setV]=useState<Inputs>(initial);
 const [result,setResult]=useState<Outputs|null>(null);
 const [error,setError]=useState("");
 const [showAdvanced,setShowAdvanced]=useState(false);
 const [company,setCompany]=useState("Issuer / project");
 const set=(key:keyof Inputs,value:string)=>setV(old=>({...old,[key]:value}));
 const validation=useMemo(()=>({weights:Number(v.debtWeight)+Number(v.equityWeight),target:Number(v.targetDebt)+Number(v.targetEquity)}),[v]);
 const validationChecks: ValidationCheck[] = result ? [
  {label:"Current capital structure",status:Math.abs(validation.weights-100)<0.0001?"passed":"failed",detail:`Current debt and equity weights total ${validation.weights.toFixed(2)}%; the model requires 100%.`},
  {label:"Target capital structure",status:Math.abs(validation.target-100)<0.0001?"passed":"failed",detail:`Target debt and equity weights total ${validation.target.toFixed(2)}%; the model requires 100%.`},
  {label:"Calculated outputs",status:Object.values(result).every(Number.isFinite)?"passed":"failed",detail:"Checks that CAPM, WACC and beta outputs are finite numeric values."},
  {label:"Country-risk treatment",status:parseFloat(v.countryPremium)>0?"warning":"passed",detail:parseFloat(v.countryPremium)>0?"Confirm the country risk premium is not already embedded in ERP or forecast cash flows.":"No separate country premium added; confirm the ERP treatment is appropriate."},
  {label:"Source and currency evidence",status:"warning",detail:"Record the source, observation date, currency and horizon for the risk-free rate, beta, ERP, debt cost and capital weights. TEI cannot verify these inputs from this calculator alone."},
 ] : [];
 function importAssumptions(records: SpreadsheetRecord[]) {
  const aliases: Record<string,keyof Inputs> = {
   risk_free_rate:"riskFree",risk_free_rate_rf:"riskFree",rf:"riskFree",
   beta:"beta",levered_beta:"beta",levered_equity_beta:"beta",
   equity_risk_premium:"erp",erp:"erp",country_risk_premium:"countryPremium",
   debt_weight:"debtWeight",debt_w:"debtWeight",equity_weight:"equityWeight",equity_w:"equityWeight",
   pre_tax_cost_of_debt:"preTaxDebt",pre_tax_debt:"preTaxDebt",tax_rate:"taxRate",
   debt_beta:"debtBeta",unlevered_beta:"unleveredBeta",target_debt:"targetDebt",
   target_debt_weight:"targetDebt",target_equity:"targetEquity",target_equity_weight:"targetEquity",
  };
  const updates: Partial<Inputs> = {};
  for (const record of records) {
   const parameter = normalizeSpreadsheetHeader(
    getSpreadsheetValue(record,["parameter","input","assumption","field","name"]),
   );
   const value = getSpreadsheetValue(record,["value","amount","input_value"]);
   if (parameter && value && aliases[parameter]) {
    updates[aliases[parameter]] = value;
    continue;
   }
   for (const [header, rawValue] of Object.entries(record)) {
    const key = aliases[normalizeSpreadsheetHeader(header)];
    if (key && rawValue) updates[key] = rawValue;
   }
  }
  if (!Object.keys(updates).length) {
   throw new Error("No recognized cost-of-capital assumptions were found.");
  }
  setV(current=>({...current,...updates}));
  setResult(null);
  setError("");
 }
 function run(){setError("");try{setResult(compute(v));}catch(e){setResult(null);setError(e instanceof Error?e.message:"Unable to calculate.");}}
 function reset(){setV(initial);setResult(null);setError("");setCompany("Issuer / project");}
 function example(){setV({...initial});setCompany("Example company");setResult(null);setError("");}
 function exportCsv(){
  if(!result)return;
  const rows=[["Company",company],["Currency","TZS"],["Risk-free rate",v.riskFree+"%"],["Levered beta",v.beta],["Equity risk premium",v.erp+"%"],["Country risk premium",v.countryPremium+"%"],["Pre-tax cost of debt",v.preTaxDebt+"%"],["Tax rate",v.taxRate+"%"],["Debt weight",v.debtWeight+"%"],["Equity weight",v.equityWeight+"%"],["CAPM cost of equity",pct(result.capm)],["Country-adjusted cost of equity",pct(result.costEquity)],["After-tax cost of debt",pct(result.costDebtAfterTax)],["WACC",pct(result.wacc)],["Unlevered beta",fmt(result.unleveredBeta)],["Target relevered beta",fmt(result.releveredBeta)]];
  const csv=rows.map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(",")).join("\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="tei-cost-of-capital.csv";a.click();URL.revokeObjectURL(url);
 }
 return <main className="cc-page">
  <header className="cc-top"><Link href="/" className="cc-back"><ArrowLeft size={16}/> TEI workspace</Link><nav className="cc-nav" aria-label="Financial modelling tools"><Link href="/financial-metrics">Performance &amp; risk</Link><Link href="/cost-of-capital" aria-current="page">Cost of capital</Link></nav><div><ShieldCheck size={14}/> FINANCIAL MODELLING LAB</div></header>
  <section className="cc-hero"><div className="cc-kicker"><Calculator size={15}/> CAPITAL STRUCTURE &amp; DISCOUNT RATE</div><h1>Cost of capital <em>laboratory.</em></h1><p>Build a transparent CAPM and WACC estimate, test capital structure assumptions and translate observed beta into a target levered beta.</p><div className="cc-tags"><span>CAPM</span><span>WACC</span><span>Hamada beta</span><span>Country risk</span></div></section>
  <section className="cc-notice"><Info size={17}/><div><strong>Analyst-controlled assumptions</strong><p>Enter rates and weights from verified sources. TEI does not invent a risk-free rate, beta, ERP, debt cost, tax rate or market capitalisation. All rates are percentages, not decimals.</p></div></section>
  <div className="cc-layout">
   <section className="cc-card">
    <div className="cc-card-head"><div><span>01 / MODEL INPUTS</span><h2>Build your capital cost</h2><p>All percentage fields accept values such as 11.75 for 11.75%.</p></div><button className="cc-quiet" onClick={example} type="button">Fill in an example</button></div>
    <SpreadsheetImport
     title="Import model assumptions"
     instructions="CSV or XLSX in parameter,value rows, or one row with named assumption columns. Rates and weights use the calculator's percentage units."
     onImport={importAssumptions}
    />
    <div className="cc-section"><h3><b>01</b> Cost of equity · CAPM</h3><div className="cc-grid">
     <label className="cc-field cc-full"><span>Issuer / project name</span><input type="text" value={company} maxLength={80} onChange={e=>setCompany(e.target.value)}/></label>
     <Field label="Risk-free rate (Rf)" value={v.riskFree} onChange={x=>set("riskFree",x)} help="e.g. government bond yield matched to valuation horizon"/>
     <Field label="Levered equity beta (βL)" value={v.beta} onChange={x=>set("beta",x)} help="Regression beta or approved peer-derived beta" unit="β"/>
     <Field label="Equity risk premium (ERP)" value={v.erp} onChange={x=>set("erp",x)} help="Expected market return above risk-free rate"/>
     <Field label="Country risk premium" value={v.countryPremium} onChange={x=>set("countryPremium",x)} help="Incremental premium; avoid double counting country risk in ERP"/>
    </div></div>
    <div className="cc-section"><h3><b>02</b> Cost of debt &amp; capital structure</h3><div className="cc-grid">
     <Field label="Pre-tax cost of debt (Kd)" value={v.preTaxDebt} onChange={x=>set("preTaxDebt",x)} help="Marginal borrowing rate, not historical coupon"/>
     <Field label="Corporate tax rate (T)" value={v.taxRate} onChange={x=>set("taxRate",x)} help="Use the applicable marginal tax rate"/>
     <Field label="Debt weight (D/V)" value={v.debtWeight} onChange={x=>set("debtWeight",x)} help="Market-value debt weight"/>
     <Field label="Equity weight (E/V)" value={v.equityWeight} onChange={x=>set("equityWeight",x)} help="Market-value equity weight"/>
    </div><div className={Math.abs(validation.weights-100)<.0001?"cc-weight-ok":"cc-weight-warning"}>Current capital structure: <strong>{validation.weights.toFixed(2)}%</strong> {Math.abs(validation.weights-100)<.0001?"· balanced":"· weights must total 100%"}</div></div>
    <div className="cc-section"><button className="cc-advanced-toggle" onClick={()=>setShowAdvanced(x=>!x)} type="button">{showAdvanced?"− Hide":"＋ Show"} advanced beta &amp; target structure assumptions</button>{showAdvanced?<div className="cc-advanced"><div className="cc-grid">
     <Field label="Debt beta (βD)" value={v.debtBeta} onChange={x=>set("debtBeta",x)} help="Simplified Hamada assumes zero debt beta; set explicitly for extension" unit="β"/>
     <Field label="Unlevered beta (βU)" value={v.unleveredBeta} onChange={x=>set("unleveredBeta",x)} help="Leave blank to derive from current beta and D/E" unit="β"/>
     <Field label="Target debt weight" value={v.targetDebt} onChange={x=>set("targetDebt",x)} help="Target market-value debt / total capital"/>
     <Field label="Target equity weight" value={v.targetEquity} onChange={x=>set("targetEquity",x)} help="Target market-value equity / total capital"/>
    </div><div className="cc-weight-ok">Target structure: <strong>{validation.target.toFixed(2)}%</strong> {Math.abs(validation.target-100)<.0001?"· balanced":"· must total 100%"}</div><p className="cc-method-small">Beta unlevering/relevering includes the debt beta assumption. Set debt beta to zero for the conventional simplified Hamada formula.</p></div>:null}</div>
    <div className="cc-form-actions"><button className="cc-primary" onClick={run} type="button">Calculate cost of capital <ArrowLeft size={15}/></button><button className="cc-reset" onClick={reset} type="button"><RotateCcw size={14}/> Reset</button></div>
    {error?<div className="cc-error" role="alert">{error}</div>:null}
   </section>
   <aside className="cc-side">
    <div className="cc-card cc-method"><span className="cc-side-kicker">MODEL BLUEPRINT</span><h2>From market risk to discount rate.</h2>
     <div className="cc-step"><b>1</b><div><strong>CAPM</strong><code>Ke = Rf + βL × ERP</code><small>Country risk premium can be added separately.</small></div></div>
     <div className="cc-step"><b>2</b><div><strong>After-tax debt cost</strong><code>Kd × (1 − T)</code><small>Interest tax shield under the assumed tax rate.</small></div></div>
     <div className="cc-step"><b>3</b><div><strong>Weighted average cost</strong><code>WACC = E/V × Ke + D/V × Kd(1−T)</code><small>Weights must sum to 100%.</small></div></div>
     <div className="cc-step"><b>4</b><div><strong>Beta relevering</strong><code>βL = βU × [1 + (1−T) × D/E]</code><small>Simplified zero-debt-beta Hamada relationship.</small></div></div>
     <div className="cc-side-foot"><ShieldCheck size={15}/> Transparent inputs · reproducible outputs</div>
    </div>
    <div className="cc-card cc-context"><span className="cc-side-kicker">TANZANIA RESEARCH CONTEXT</span><h3>Source discipline</h3><p>For DSE valuation work, document the source and observation date for the government bond yield, market ERP, beta estimation window, borrowing rate, tax assumption and market-value capital weights.</p><p>Do not add a country risk premium if it is already embedded in the ERP or cash flows.</p></div>
   </aside>
  </div>
  <section className="cc-results">
   <div className="cc-result-heading"><div><span>02 / MODEL OUTPUTS</span><h2>Cost of capital dashboard</h2><p>{result?company+" · TZS · based on current input assumptions":"Calculate to populate the results dashboard."}</p></div>{result?<button className="cc-quiet" onClick={exportCsv} type="button"><Download size={15}/> Export CSV</button>:null}</div>
   {result?<><section className="cc-validation" aria-label="Model validation results"><div className="cc-validation-head"><strong>Model validation</strong><span>{validationChecks.filter(check=>check.status==="passed").length} passed · {validationChecks.filter(check=>check.status==="warning").length} warnings · {validationChecks.filter(check=>check.status==="failed").length} failed</span></div>{validationChecks.map(check=><div className="cc-validation-row" key={check.label}><b className={`cc-validation-status ${check.status}`}>{check.status}</b><div><strong>{check.label}</strong><p>{check.detail}</p></div></div>)}</section><div className="cc-highlight"><div><span>WEIGHTED AVERAGE COST OF CAPITAL</span><strong>{pct(result.wacc)}</strong><small>Primary discount rate output for enterprise DCF, subject to model consistency.</small></div><div className="cc-wacc-equation"><span>Weighted components</span><b>{pct(result.equityWeight)} × {pct(result.costEquity)}</b><b>+ {pct(result.debtWeight)} × {pct(result.costDebtAfterTax)}</b></div></div>
    <div className="cc-output-grid">
     <Output label="CAPM cost of equity" value={pct(result.capm)} help="Rf + levered beta × ERP"/>
     <Output label="Country-adjusted cost of equity" value={pct(result.costEquity)} help="CAPM plus country risk premium"/>
     <Output label="After-tax cost of debt" value={pct(result.costDebtAfterTax)} help="Pre-tax debt cost × (1 − tax)"/>
     <Output label="Unlevered beta" value={fmt(result.unleveredBeta)} help="Derived or analyst-supplied asset beta"/>
     <Output label="Target relevered beta" value={fmt(result.releveredBeta)} help="Hamada beta at target D/E"/>
     <Output label="Total equity premium" value={pct(result.totalPremium)} help="Levered beta × ERP plus country premium"/>
    </div>
    <div className="cc-audit"><strong>Calculation notes</strong><p>Cost of equity = Rf + βL × ERP + country premium. WACC uses the entered market-value capital weights. If unlevered beta is not supplied, TEI derives it from current levered beta, debt/equity and tax rate. Target beta is then relevered using target debt/equity. Currency selection does not change the rate calculations; document currency consistency separately.</p></div>
   </>:<div className="cc-empty"><Calculator size={28}/><strong>Your outputs will appear here</strong><p>Complete the assumptions and run the calculator. The results will include CAPM cost of equity, after-tax debt cost, WACC and target beta.</p></div>}
  </section>
  <footer className="cc-footer"><span>TANZANIA EQUITY INTELLIGENCE</span><span>Cost of capital · Transparent methodology · Analyst-supplied assumptions</span></footer>
 </main>;
}
