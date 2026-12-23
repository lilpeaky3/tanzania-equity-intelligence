"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  calculateAssetWeights,
  normalizeSavedPortfolio,
  type PortfolioPrice,
  type PortfolioTransaction,
  type TransactionKind,
} from "./portfolio-studio-model";
import { SandboxHoldingsPanel } from "./sandbox-holdings-panel";
import { isSandboxAsset, sandboxLatestQuote, sandboxPrice } from "@/features/market-data-sandbox/sandbox-portfolio";
import "./portfolio-studio.css";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE } from "@/features/market-data-sandbox/synthetic-market-constants";
import { PortfolioAllocationChart } from "./portfolio-allocation-chart";

const KEY="tei.portfolio-studio.v1";
const PENDING_MARKET_PRICE_KEY="tei.portfolio-studio.pending-market-price.v1";
const money=(n:number)=>new Intl.NumberFormat("en-TZ",{style:"currency",currency:"TZS",maximumFractionDigits:0}).format(n);
const today=new Date().toISOString().slice(0,10);
const emptyForm={portfolio:"Main portfolio",date:today,kind:"BUY" as TransactionKind,assetId:"",quantity:"",price:"",fees:"0",note:""};
export function PortfolioStudioWorkspace(){
 const [transactions,setTransactions]=useState<PortfolioTransaction[]>([]);
 const [prices,setPrices]=useState<PortfolioPrice[]>([]);
 const [portfolioName,setPortfolioName]=useState("Main portfolio");
 const [form,setForm]=useState(emptyForm);
 const [priceForm,setPriceForm]=useState({assetId:"",price:"",asOf:today});
 const [demoTicker,setDemoTicker]=useState("SYNTH01");
 const [demoLoading,setDemoLoading]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [filter,setFilter]=useState("All portfolios");
 const [showPortfolioManager,setShowPortfolioManager]=useState(false);
 const [searchQuery,setSearchQuery]=useState("");
 const [workspaceNavOpen,setWorkspaceNavOpen]=useState(true);
 const [activeWorkspaceSection,setActiveWorkspaceSection]=useState("sandbox");
 useEffect(()=>{
  const ids=["sandbox","transactions","valuation","holdings","allocation","comparison","audit"];
  const nodes=ids.map(id=>document.getElementById(id)).filter((node):node is HTMLElement=>node instanceof HTMLElement);
  if(!nodes.length)return;
  const observer=new IntersectionObserver(entries=>{
   const visibleEntries=entries.filter(entry=>entry.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio);
   if(visibleEntries[0])setActiveWorkspaceSection(visibleEntries[0].target.id);
  },{rootMargin:"-12% 0px -72% 0px",threshold:[0,.15,.35,.6]});
  nodes.forEach(node=>observer.observe(node));
  return()=>observer.disconnect();
 },[]);
 useEffect(() => {
  let active = true;
  queueMicrotask(() => {
   if (!active) return;
   try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) {
     const data = normalizeSavedPortfolio(JSON.parse(raw) as unknown);
     if (data) {
      setTransactions(data.transactions);
      setPrices(data.prices);
     }
    }
    const pendingRaw = sessionStorage.getItem(PENDING_MARKET_PRICE_KEY);
    if (pendingRaw !== null) {
     const pending = JSON.parse(pendingRaw) as { assetId?: unknown; price?: unknown; asOf?: unknown; sourceCode?: unknown };
     if (pending.sourceCode === "TEI_SYNTHETIC_DEMO" && typeof pending.assetId === "string" && /^[A-Z0-9._-]{1,32}$/.test(pending.assetId) && typeof pending.price === "number" && Number.isFinite(pending.price) && pending.price > 0 && typeof pending.asOf === "string" && /^\d{4}-\d{2}-\d{2}$/.test(pending.asOf)) {
      const assetId = pending.assetId;
      const price = pending.price;
      const asOf = pending.asOf;
      setPrices(current => [...current.filter(item => item.portfolio !== "Main portfolio" || item.assetId !== assetId), { portfolio: "Main portfolio", assetId, price, asOf, sourceCode: "TEI_SYNTHETIC_DEMO" }]);
      setPriceForm({ assetId, price: String(price), asOf });
      setMessage(`Applied ${assetId} synthetic sample close ${money(price)} dated ${asOf} to Main portfolio. Simulation input only; not an actual DSE quote. No trade was created.`);
     }
     sessionStorage.removeItem(PENDING_MARKET_PRICE_KEY);
    }
   } catch {
    setError("Saved local portfolio data could not be read. Export a backup before clearing browser data.");
   } finally {
    setLoaded(true);
   }
  });
  return () => { active = false; };
 }, []);
 useEffect(() => {
  if (!loaded) return;
  try { localStorage.setItem(KEY, JSON.stringify({ transactions, prices })); window.dispatchEvent(new Event("tei:portfolio-studio-change")); } catch { /* Keep the in-memory portfolio usable if browser storage is full. */ }
 }, [transactions, prices, loaded]);
 const names=useMemo(()=>[...new Set([...transactions.map(t=>t.portfolio),...prices.map(p=>p.portfolio),portfolioName].filter(Boolean))].sort(),[transactions,prices,portfolioName]);
 const visible=filter==="All portfolios"?transactions:transactions.filter(t=>t.portfolio===filter);
 const holdings=useMemo(()=>{
 const grouped=new Map<string,{portfolio:string;assetId:string;shares:number;buyCost:number;sellProceeds:number;dividends:number;fees:number}>();
 for(const t of visible){const key=t.portfolio+"::"+t.assetId;const h=grouped.get(key)??{portfolio:t.portfolio,assetId:t.assetId,shares:0,buyCost:0,sellProceeds:0,dividends:0,fees:0};
   if(t.kind==="BUY"){h.shares+=t.quantity;h.buyCost+=t.quantity*t.price;}
   if(t.kind==="SELL"){h.shares-=t.quantity;h.sellProceeds+=t.quantity*t.price;}
   if(t.kind==="DIVIDEND")h.dividends+=t.price;
   h.fees+=t.fees;grouped.set(key,h);
  }
 return [...grouped.values()].map(h=>{const p=prices.find(x=>x.portfolio===h.portfolio&&x.assetId===h.assetId);const marketValue=p?h.shares*p.price:null;const netCapital=h.buyCost-h.sellProceeds+h.fees;return {...h,marketPrice:p?.price??null,asOf:p?.asOf??null,priceSource:p?.sourceCode??"MANUAL_ENTRY",marketValue,netCapital,unrealized:marketValue===null?null:marketValue-netCapital,returnValue:marketValue===null?null:marketValue-netCapital+h.dividends};});
 },[visible,prices]);
 const allocationBase=useMemo(()=>{
  const active=holdings.filter(h=>h.shares>0);
  if(filter!=="All portfolios")return active.map(({assetId,marketValue,returnValue})=>({assetId,marketValue,returnValue}));
  const grouped=new Map<string,{assetId:string;marketValue:number|null;returnValue:number|null}>();
  for(const holding of active){const item=grouped.get(holding.assetId)??{assetId:holding.assetId,marketValue:0,returnValue:0};item.marketValue=item.marketValue===null||holding.marketValue===null?null:item.marketValue+holding.marketValue;item.returnValue=item.returnValue===null||holding.returnValue===null?null:item.returnValue+holding.returnValue;grouped.set(holding.assetId,item);}
  return [...grouped.values()];
 },[holdings,filter]);
 const allocation=useMemo(()=>calculateAssetWeights(allocationBase),[allocationBase]);
 const weightedHoldings=allocation.holdings;
 const holdingsWithWeights=holdings.map(h=>({...h,weightPercent:h.shares>0&&allocation.totalMarketValue!==null&&allocation.totalMarketValue>0&&h.marketValue!==null?(h.marketValue/allocation.totalMarketValue)*100:null}));
 const normalizedSearch=searchQuery.trim().toLowerCase();
 const filteredTransactions=useMemo(()=>[...visible].filter(t=>!normalizedSearch||`${t.portfolio} ${t.assetId} ${t.kind} ${t.note}`.toLowerCase().includes(normalizedSearch)).reverse(),[visible,normalizedSearch]);
 const filteredHoldings=useMemo(()=>holdingsWithWeights.filter(h=>!normalizedSearch||`${h.portfolio} ${h.assetId}`.toLowerCase().includes(normalizedSearch)),[holdingsWithWeights,normalizedSearch]);
 const totals=useMemo(()=>({invested:holdings.reduce((s,h)=>s+h.netCapital,0),dividends:holdings.reduce((s,h)=>s+h.dividends,0),marketValue:allocation.totalMarketValue,realized:holdings.reduce((s,h)=>s+h.sellProceeds,0)}),[holdings,allocation.totalMarketValue]);
 const allocationPriceRows=holdings.filter(h=>h.shares>0);
 const allocationSourceLabel=allocationPriceRows.length>0&&allocationPriceRows.every(h=>h.priceSource==="TEI_SYNTHETIC_DEMO")?"Synthetic Demo Data":allocationPriceRows.every(h=>h.priceSource==="MANUAL_ENTRY")?"Manual / External Inputs":"Mixed Data Sources";
 const allocationAsOf=allocationPriceRows.map(h=>h.asOf).filter((date):date is string=>Boolean(date)).sort().at(-1)??"Not available";
 const allocationChartData=useMemo(()=>weightedHoldings.filter(h=>h.marketValue!==null&&h.marketValue>0).map(h=>({name:h.assetId,value:h.marketValue??0})),[weightedHoldings]);
 const portfolios=useMemo(()=>names.map(name=>{const rows=transactions.filter(t=>t.portfolio===name);const dividends=rows.filter(t=>t.kind==="DIVIDEND").reduce((s,t)=>s+t.price,0);const buys=rows.filter(t=>t.kind==="BUY").reduce((s,t)=>s+t.quantity*t.price+t.fees,0);const sells=rows.filter(t=>t.kind==="SELL").reduce((s,t)=>s+t.quantity*t.price-t.fees,0);return{name,transactions:rows.length,assetCount:new Set(rows.map(t=>t.assetId)).size,netInvested:buys-sells,dividends};}),[names,transactions]);
 function addTransaction(e:FormEvent){e.preventDefault();setError("");setMessage("");const q=Number(form.quantity),p=Number(form.price),fees=Number(form.fees),assetId=form.assetId.trim().toUpperCase();if(!assetId||!form.date||!Number.isFinite(q)||!Number.isFinite(p)||!Number.isFinite(fees)||q<0||p<0||fees<0){setError("Enter a valid asset ID, date, quantity, price/amount and non-negative fees.");return;}if(form.kind!=="DIVIDEND"&&(q<=0||p<=0)){setError("Buy and sell transactions require positive quantity and price.");return;}if(form.kind==="DIVIDEND"&&p<=0){setError("Dividend amount must be positive.");return;}if(form.kind==="SELL"){const available=transactions.filter(t=>t.portfolio===form.portfolio&&t.assetId===assetId).reduce((s,t)=>s+(t.kind==="BUY"?t.quantity:t.kind==="SELL"?-t.quantity:0),0);if(q>available){setError("Sale quantity exceeds recorded holdings for this asset ID. Add or correct purchase records first.");return;}}
 const row:PortfolioTransaction={id:crypto.randomUUID(),portfolio:form.portfolio.trim(),date:form.date,kind:form.kind,assetId,quantity:form.kind==="DIVIDEND"?0:q,price:p,fees,note:form.note.trim(),...(isSandboxAsset(assetId)?{sourceCode:"TEI_SYNTHETIC_DEMO"}:{})};setTransactions(old=>[...old,row].sort((a,b)=>a.date.localeCompare(b.date)));setPortfolioName(form.portfolio.trim());setForm({...emptyForm,portfolio:form.portfolio.trim()});setMessage("Transaction recorded in this browser.");}
 function addPrice(e:FormEvent){e.preventDefault();setError("");setMessage("");const price=Number(priceForm.price),assetId=priceForm.assetId.trim().toUpperCase();if(!assetId||!Number.isFinite(price)||price<=0){setError("Enter a valid asset ID and positive observed price.");return;}const row={portfolio:filter==="All portfolios"?portfolioName:filter,assetId,price,asOf:priceForm.asOf,sourceCode:"MANUAL_ENTRY"};setPrices(old=>[...old.filter(p=>p.portfolio!==row.portfolio||p.assetId!==row.assetId),row]);setMessage("Manual valuation updated. Asset weights and valuation metrics recalculate automatically.");setPriceForm({assetId:"",price:"",asOf:today});}
 async function loadSyntheticMarketPrice(){
  setError("");setMessage("");setDemoLoading(true);
  try{
   const response=await fetch(`/api/market-data/equity-daily-bars?instrument_code=${encodeURIComponent(demoTicker)}&start_date=${SANDBOX_FIRST_DATE}&end_date=${SANDBOX_LAST_DATE}&limit=500`,{cache:"no-store"});
   const payload=await response.json() as {records?:Array<{trade_date:string;close_price:string|number|null;source_code?:string;source_record_reference?:string}>;detail?:string};
   if(!response.ok)throw new Error(payload.detail||`Market data request failed (HTTP ${response.status}).`);
   const rows=(payload.records??[]).filter(row=>row.source_code==="TEI_SYNTHETIC_DEMO"&&row.close_price!==null&&Number.isFinite(Number(row.close_price))).sort((a,b)=>b.trade_date.localeCompare(a.trade_date));
   const latest=rows[0];
   if(!latest)throw new Error("No permitted synthetic observations were returned for this instrument. Confirm your market-data access and the sample date range. If the sandbox data has not been imported yet, export it from the DSE Data Sandbox and import it with source TEI_SYNTHETIC_DEMO.");
   const portfolio=filter==="All portfolios"?portfolioName:filter;
   const price=Number(latest.close_price);
   setPrices(old=>[...old.filter(item=>item.portfolio!==portfolio||item.assetId!==demoTicker),{portfolio,assetId:demoTicker,price,asOf:latest.trade_date,sourceCode:"TEI_SYNTHETIC_DEMO"}]);
   setPriceForm({assetId:demoTicker,price:String(price),asOf:latest.trade_date});
   setMessage(`Loaded ${demoTicker} closing price ${money(price)} dated ${latest.trade_date} from TEI_SYNTHETIC_DEMO. Portfolio valuation and weights have recalculated. Synthetic test data only.`);
  }catch(cause){setError(cause instanceof Error?cause.message:"Could not load the synthetic market price.");}
  finally{setDemoLoading(false);}
 }
 const sandboxTarget=filter==="All portfolios"?portfolioName:filter;
 const inScope=(portfolio:string)=>filter==="All portfolios"||portfolio===filter;
 const sandboxCount=transactions.filter(t=>t.sourceCode==="TEI_SYNTHETIC_DEMO"&&inScope(t.portfolio)).length;
 function notify(text:string,isError=false){if(isError){setError(text);setMessage("");}else{setMessage(text);setError("");}}
 function addSandbox(newTransactions:PortfolioTransaction[],newPrices:PortfolioPrice[]){setTransactions(old=>[...old,...newTransactions].sort((a,b)=>a.date.localeCompare(b.date)));setPrices(old=>[...old.filter(o=>!newPrices.some(n=>n.portfolio===o.portfolio&&n.assetId===o.assetId)),...newPrices]);}
 function refreshSandboxPrices(){const pairs=new Map<string,{portfolio:string;assetId:string}>();for(const t of transactions)if(isSandboxAsset(t.assetId)&&inScope(t.portfolio))pairs.set(t.portfolio+"::"+t.assetId,{portfolio:t.portfolio,assetId:t.assetId});const fresh=[...pairs.values()].flatMap(({portfolio,assetId})=>{const q=sandboxLatestQuote(assetId);return q?[sandboxPrice(portfolio,assetId,q)]:[];});setPrices(old=>[...old.filter(o=>!fresh.some(n=>n.portfolio===o.portfolio&&n.assetId===o.assetId)),...fresh]);notify(`Updated ${fresh.length} sandbox valuation price${fresh.length===1?"":"s"} to the latest sandbox close.`);}
 function removeSandbox(){if(!window.confirm(`Remove all sandbox test transactions${filter==="All portfolios"?" from every portfolio":" from "+filter}? Your own records are not affected.`))return;setTransactions(old=>old.filter(t=>!(t.sourceCode==="TEI_SYNTHETIC_DEMO"&&inScope(t.portfolio))));setPrices(old=>old.filter(p=>!(p.sourceCode==="TEI_SYNTHETIC_DEMO"&&inScope(p.portfolio))));notify("Removed sandbox test data.");}
 function exportCsv(){const rows=[["portfolio","date","type","asset_id","quantity","price_or_dividend_tzs","fees_tzs","note","source"],...transactions.map(t=>[t.portfolio,t.date,t.kind,t.assetId,String(t.quantity),String(t.price),String(t.fees),t.note,t.sourceCode??""])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="tei-portfolio-transactions.csv";a.click();URL.revokeObjectURL(url);}
 return <main className={workspaceNavOpen?"ps-shell":"ps-shell ps-nav-collapsed"}>
 <header className="ps-commandbar">
  <div className="ps-command-brand"><span className="ps-brand-mark">▥</span><span><strong>Portfolio Management Studio | TEI</strong><small>Workspace&nbsp; / &nbsp;Portfolio Management</small></span></div>
  <div className="ps-command-actions"><span className="ps-environment"><i/> DEVELOPMENT</span><label className="ps-global-search"><span>⌕</span><input aria-label="Search assets and transactions" placeholder="Search assets, transactions…" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/>{searchQuery?<button type="button" className="ps-search-clear" aria-label="Clear search" onClick={()=>setSearchQuery("")}>×</button>:null}</label><span className="ps-command-avatar">D</span></div>
 </header>
 <aside id="ps-workspace-sidebar" className="ps-sidebar">
  <div className="ps-sidebar-section">
   <label htmlFor="ps-portfolio-select">PORTFOLIO SELECTOR</label>
   <select id="ps-portfolio-select" value={filter} onChange={e=>{setFilter(e.target.value);if(e.target.value!=="All portfolios"){setPortfolioName(e.target.value);setForm(f=>({...f,portfolio:e.target.value}));}}}>
    <option value="All portfolios">All portfolios</option>{names.map(n=><option key={n} value={n}>{n}</option>)}
   </select>
   <button type="button" className="ps-manage-trigger" onClick={()=>setShowPortfolioManager(v=>!v)}>{showPortfolioManager?"Close manager":"＋ New or Manage"}</button>
   {showPortfolioManager?<form className="ps-sidebar-manager" onSubmit={e=>{e.preventDefault();const name=portfolioName.trim();if(name){setFilter(name);setForm(f=>({...f,portfolio:name}));setMessage("Portfolio selected. Add its transactions below.");setShowPortfolioManager(false);}}}><label>Portfolio name<input value={portfolioName} onChange={e=>setPortfolioName(e.target.value)} maxLength={60}/></label><button type="submit">Save / select</button></form>:null}
  </div>
  <nav className="ps-local-nav" aria-label="Portfolio workspace navigation" onClick={e=>{const target=e.target as HTMLElement;if(target.closest("a")&&window.matchMedia("(max-width: 820px)").matches)setWorkspaceNavOpen(false);}}>
   <a href="#sandbox" className={activeWorkspaceSection==="sandbox"?"is-current":""}>◈&nbsp; Sandbox Test Data</a>
   <a href="#transactions" className={activeWorkspaceSection==="transactions"?"is-current":""}>⇄&nbsp; Transaction Register</a>
   <a href="#allocation" className={activeWorkspaceSection==="allocation"?"is-current":""}>◉&nbsp; Asset Allocation</a>
   <a href="#holdings" className={activeWorkspaceSection==="holdings"?"is-current":""}>▤&nbsp; Holdings &amp; Performance</a>
   <a href="#comparison" className={activeWorkspaceSection==="comparison"?"is-current":""}>⚖&nbsp; Compare Portfolio Records</a>
   <a href="#audit" className={activeWorkspaceSection==="audit"?"is-current":""}>▧&nbsp; Auditable Register</a>
  </nav>
  <div className="ps-sidebar-footer"><a href="#audit">↓&nbsp; Export CSV</a><a href="#valuation">⚙&nbsp; Valuation Settings</a></div>
 </aside>
 <div className="ps-main"><div className="ps-content">
 <div className="ps-heading ps-legacy-heading"><div><div className="ps-kicker">INVESTOR WORKSPACE</div><h1>Portfolio Management Studio</h1><p>Record transactions, monitor distributions and compare portfolio activity.</p></div><Link href="/">← Workspace</Link></div>
 <div className="ps-notice"><strong>Local workspace · not synced to an account</strong><span>Records are stored in this browser only. You can apply simulated prices directly from the DSE Data Sandbox or enter a permitted source price manually. Synthetic values are simulation inputs, not DSE quotes. Export regular backups; clearing browser data may erase this workspace.</span></div>
 {error?<p className="ps-error" role="alert">{error}</p>:null}{message?<p className="ps-message" role="status">{message}</p>:null}
 <section id="sandbox" className="ps-sandbox-region"><SandboxHoldingsPanel portfolio={sandboxTarget} holdings={weightedHoldings.map(h=>({assetId:h.assetId,weightPercent:h.weightPercent}))} sandboxTransactionCount={sandboxCount} onAdd={addSandbox} onRefreshPrices={refreshSandboxPrices} onRemove={removeSandbox} onNotify={notify}/></section>
 <section className="ps-panel ps-legacy-portfolio-selector"><div className="ps-panel-head"><div><div className="ps-kicker">PORTFOLIO SELECTOR</div><h2>Manage portfolios</h2></div><button onClick={()=>setFilter("All portfolios")} className={filter==="All portfolios"?"ps-active":""}>All portfolios</button></div><div className="ps-portfolios">{names.map(n=><button key={n} onClick={()=>{setFilter(n);setPortfolioName(n);setForm(f=>({...f,portfolio:n}));}} className={filter===n?"ps-selected":""}>{n}<small>{transactions.filter(t=>t.portfolio===n).length} transactions</small></button>)}</div><form className="ps-new-portfolio" onSubmit={e=>{e.preventDefault();if(portfolioName.trim()){setFilter(portfolioName.trim());setForm(f=>({...f,portfolio:portfolioName.trim()}));setMessage("Portfolio selected. Add its transactions below.");}}}><label>New or selected portfolio name<input value={portfolioName} onChange={e=>setPortfolioName(e.target.value)} maxLength={60}/></label><button type="submit">Select portfolio</button></form></section>
 <section className="ps-metrics" aria-label="Portfolio summary metrics"><article><span>NET CAPITAL DEPLOYED*</span><strong>{money(totals.invested)}</strong></article><article><span>DIVIDENDS RECORDED</span><strong>{money(totals.dividends)}</strong></article><article><span>VALUED HOLDINGS</span><strong>{totals.marketValue===null?"Incomplete":money(totals.marketValue)}</strong></article><article><span>SALE PROCEEDS</span><strong>{money(totals.realized)}</strong></article></section>
 <div className="ps-grid"><section id="transactions" className="ps-panel ps-transaction-panel"><div className="ps-kicker">TRANSACTION REGISTER</div><h2>Record an investment activity</h2><form className="ps-form" onSubmit={addTransaction}><label>Portfolio<input value={form.portfolio} onChange={e=>setForm({...form,portfolio:e.target.value})} required/></label><label>Transaction type<select value={form.kind} onChange={e=>setForm({...form,kind:e.target.value as TransactionKind})}><option value="BUY">Buy / contribution</option><option value="SELL">Sell / disposal</option><option value="DIVIDEND">Dividend received</option></select></label><label>Transaction date<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})} required/></label><label>Asset ID<input value={form.assetId} onChange={e=>setForm({...form,assetId:e.target.value})} placeholder="e.g. TBL" required/><small className="ps-field-hint">Add separate transactions for each asset ID in your portfolio.</small></label>{form.kind!=="DIVIDEND"?<label>Quantity<input type="number" min="0.000001" step="any" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})} required/></label>:null}<label>{form.kind==="DIVIDEND"?"Dividend amount (TZS)":"Unit price (TZS)"}<input type="number" min="0.000001" step="any" value={form.price} onChange={e=>setForm({...form,price:e.target.value})} required/></label><label>Fees (TZS)<input type="number" min="0" step="any" value={form.fees} onChange={e=>setForm({...form,fees:e.target.value})}/></label><label className="ps-wide">Notes<input value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="Broker, contract note reference, source…"/></label><button className="ps-primary" type="submit">Save transaction</button></form></section>
 <section id="valuation" className="ps-panel ps-valuation-panel"><div className="ps-kicker">VALUATION INPUT</div><h2>Update an asset price</h2><p className="ps-help">Enter a price from a source you have permission to use. The as-of date is retained with the valuation.</p><form className="ps-form ps-price-form" onSubmit={addPrice}><label>Asset ID<input value={priceForm.assetId} onChange={e=>setPriceForm({...priceForm,assetId:e.target.value})} required placeholder="TBL"/></label><label>Price (TZS)<input type="number" min="0" step="any" value={priceForm.price} onChange={e=>setPriceForm({...priceForm,price:e.target.value})} required/></label><label>Price date<input type="date" value={priceForm.asOf} onChange={e=>setPriceForm({...priceForm,asOf:e.target.value})} required/></label><button className="ps-primary" type="submit">Save valuation</button></form><div className="ps-demo-price-loader"><label>Load test-market price<select value={demoTicker} onChange={e=>setDemoTicker(e.target.value)}>{Array.from({length:40},(_,i)=>{const code=`SYNTH${String(i+1).padStart(2,"0")}`;return <option key={code} value={code}>{code}</option>;})}</select></label><button type="button" onClick={()=>void loadSyntheticMarketPrice()} disabled={demoLoading}>{demoLoading?"Loading…":"Load synthetic closing price"}</button><small>Reads the permitted historical observation from TEI’s market-data API and applies it to the selected portfolio. Test data only; not official DSE pricing.</small></div><div className="ps-help">Prices can still be entered manually. Synthetic prices retain their instrument and observation date in the portfolio valuation record.</div></section></div>
 <section id="allocation" className="ps-panel ps-allocation-panel"><div className="ps-panel-head"><div><div className="ps-kicker">ASSET ALLOCATION</div><h2>Portfolio weights &amp; linked metrics</h2></div><span>{weightedHoldings.length} assets</span></div><p className="ps-help ps-allocation-intro">Each weight is calculated from an asset&apos;s recorded valuation divided by total valued holdings. Demo observations and permitted real-source inputs share the same calculations; update prices to refresh weights, market values and profit/loss estimates.</p>
 {weightedHoldings.length>0&&allocation.totalMarketValue!==null&&allocation.totalMarketValue>0?<><div className="ps-allocation-summary"><div><span>Total market value</span><strong>{money(allocation.totalMarketValue)}</strong></div><div><span>Largest holding</span><strong>{[...weightedHoldings].sort((a,b)=>(b.weightPercent??0)-(a.weightPercent??0))[0]?.assetId} · {Math.max(...weightedHoldings.map(h=>h.weightPercent??0)).toFixed(1)}%</strong></div><div><span>Estimated total P/L*</span><strong>{money(weightedHoldings.reduce((total,h)=>total+(h.returnValue??0),0))}</strong></div></div><PortfolioAllocationChart data={allocationChartData} sourceLabel={allocationSourceLabel} asOf={allocationAsOf}/><div className="ps-allocation-list" role="list" aria-label="Portfolio asset allocation by asset ID">{[...weightedHoldings].sort((a,b)=>(b.weightPercent??0)-(a.weightPercent??0)).map(h=><div className="ps-allocation-row" key={h.assetId} role="listitem"><div className="ps-allocation-label"><strong>{h.assetId}</strong><span>{money(h.marketValue??0)} · P/L {money(h.returnValue??0)}</span><b>{(h.weightPercent??0).toFixed(1)}%</b></div><div className="ps-allocation-track" role="progressbar" aria-label={`${h.assetId} portfolio weight`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number((h.weightPercent??0).toFixed(1))}><span style={{width:`${h.weightPercent??0}%`}}/></div></div>)}</div></>:<p className="ps-empty">{weightedHoldings.length===0?"Add purchase records and prices for multiple assets to see portfolio weights.":"Add a manual price for every current asset to calculate complete portfolio weights."}</p>}
 <div className="ps-related-tools"><span>Enter these asset IDs and weights in:</span><Link href="/portfolio-risk">Portfolio risk &amp; stress</Link><span>Explore the synthetic efficient frontier, concentration and correlation:</span><Link href="/portfolio-analytics">Portfolio analytics</Link><span>Review dated cash-flow results in:</span><Link href="/portfolio-returns">Portfolio returns</Link></div><p className="ps-footnote">* Indicative P/L uses recorded transactions, current manual prices and recorded dividends. Weights are unavailable until every current holding has a price. These figures are not audited returns or investment advice.</p></section>
 <section id="holdings" className="ps-panel ps-holdings-panel"><div className="ps-panel-head"><div><div className="ps-kicker">HOLDINGS & PERFORMANCE</div><h2>{filter==="All portfolios"?"Consolidated holdings":filter+" holdings"}</h2></div><span>{holdings.length} positions</span></div><div className="ps-table-scroll"><table><thead><tr><th>Portfolio</th><th>Asset ID</th><th>Shares</th><th>Weight</th><th>Net capital</th><th>Dividend</th><th>Valuation price</th><th>Market value</th><th>Total P/L*</th></tr></thead><tbody>{filteredHoldings.map(h=><tr key={h.portfolio+h.assetId}><td>{h.portfolio}</td><td><strong>{h.assetId}</strong>{isSandboxAsset(h.assetId)?<> <span className="ps-test-badge">TEST DATA</span></>:null}</td><td>{h.shares.toLocaleString("en-TZ")}</td><td>{h.weightPercent===null?"Incomplete":`${h.weightPercent.toFixed(1)}%`}</td><td>{money(h.netCapital)}</td><td>{money(h.dividends)}</td><td>{h.marketPrice===null?"—":money(h.marketPrice)}<small>{h.asOf??"No price recorded"} · {h.priceSource==="TEI_SYNTHETIC_DEMO"?"Synthetic simulation":"Manual / external input"}</small></td><td>{h.marketValue===null?"—":money(h.marketValue)}</td><td>{h.returnValue===null?"Awaiting price":money(h.returnValue)}</td></tr>)}</tbody></table></div>{holdings.length===0?<p className="ps-empty">No transactions yet. Record a purchase, sale or dividend to create holdings.</p>:null}<p className="ps-footnote">* Indicative unrealized result = manually valued holdings less net recorded capital plus dividends. It is not a tax calculation or audited return. Use the Money-weighted Returns module for dated cash-flow XIRR.</p></section>
 <section id="comparison" className="ps-panel ps-comparison-panel"><div className="ps-panel-head"><div><div className="ps-kicker">PORTFOLIO COMPARISON</div><h2>Compare portfolio records</h2></div><span>{portfolios.length} portfolios</span></div><div className="ps-table-scroll"><table><thead><tr><th>Portfolio</th><th>Transactions</th><th>Asset IDs</th><th>Net capital</th><th>Dividends</th></tr></thead><tbody>{portfolios.map(p=><tr key={p.name}><td><strong>{p.name}</strong></td><td>{p.transactions}</td><td>{p.assetCount}</td><td>{money(p.netInvested)}</td><td>{money(p.dividends)}</td></tr>)}</tbody></table></div><p className="ps-footnote">Comparison uses recorded transactions only. It does not rank investment performance without complete dated cash flows and valuations.</p></section>
 <section id="audit" className="ps-panel ps-audit-panel"><div className="ps-panel-head"><div><div className="ps-kicker">AUDITABLE REGISTER</div><h2>Transaction history</h2></div><button onClick={exportCsv} disabled={!transactions.length}>Export CSV</button></div><div className="ps-table-scroll"><table><thead><tr><th>Date</th><th>Portfolio</th><th>Type</th><th>Asset ID</th><th>Quantity</th><th>Price / amount</th><th>Fees</th><th>Notes</th><th></th></tr></thead><tbody>{filteredTransactions.map(t=><tr key={t.id}><td>{t.date}</td><td>{t.portfolio}</td><td><span className="ps-kind">{t.kind}</span></td><td>{t.assetId}{t.sourceCode?<> <span className="ps-test-badge">TEST DATA</span></>:null}</td><td>{t.quantity||"—"}</td><td>{money(t.price)}</td><td>{money(t.fees)}</td><td>{t.note||"—"}</td><td><button className="ps-delete" onClick={()=>setTransactions(old=>old.filter(x=>x.id!==t.id))} aria-label={"Delete "+t.kind+" "+t.assetId}>Delete</button></td></tr>)}</tbody></table></div>{visible.length===0?<p className="ps-empty">No transactions recorded for this portfolio.</p>:null}</section>
 <footer className="ps-footer"><span>{loaded?transactions.length+" locally saved transactions":"Loading local records…"}</span><span>Local browser storage · CSV export available</span></footer>
 </div></div></main>;
}
