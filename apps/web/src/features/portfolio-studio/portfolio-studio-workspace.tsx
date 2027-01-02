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
import { ListedSharePanel } from "./listed-share-panel";
import { latestQuote, portfolioPrice } from "@/features/market-data/portfolio-prices";
import "./portfolio-studio.css";
import { EARLIER_SOURCE, TICKERS, canonicalTickerFor, isListedShare, pricedByTei, shareLabel, sourceName } from "@/features/market-data/market-data";
import { PortfolioAllocationChart } from "./portfolio-allocation-chart";

const KEY="tei.portfolio-studio.v1";
/** A copy of everything, made once, before test records priced by an earlier version are left out. */
const EARLIER_COPY_KEY="tei.portfolio-studio.before-market-data";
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
 const [marketTicker,setMarketTicker]=useState(TICKERS[0]);
 const [loaded,setLoaded]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [filter,setFilter]=useState("All portfolios");
 useEffect(() => {
  let active = true;
  queueMicrotask(() => {
   if (!active) return;
   try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) {
     const data = normalizeSavedPortfolio(JSON.parse(raw) as unknown);
     if (data) {
      const old = (item: { sourceCode?: string }) => item.sourceCode === EARLIER_SOURCE;
      if (data.transactions.some(old) || data.prices.some(old)) localStorage.setItem(EARLIER_COPY_KEY, raw);
      setTransactions(data.transactions.filter((item) => !old(item)).map((item) => isListedShare(item.assetId) ? { ...item, assetId: canonicalTickerFor(item.assetId) } : item));
      setPrices(data.prices.filter((item) => !old(item)).map((item) => isListedShare(item.assetId) ? { ...item, assetId: canonicalTickerFor(item.assetId) } : item));
     }
    }
    const pendingRaw = sessionStorage.getItem(PENDING_MARKET_PRICE_KEY);
    if (pendingRaw !== null) {
     const pending = JSON.parse(pendingRaw) as { assetId?: unknown; price?: unknown; asOf?: unknown; sourceCode?: unknown };
     if (typeof pending.sourceCode === "string" && pricedByTei(pending.sourceCode) && typeof pending.assetId === "string" && /^[A-Z0-9._-]{1,32}$/.test(pending.assetId) && typeof pending.price === "number" && Number.isFinite(pending.price) && pending.price > 0 && typeof pending.asOf === "string" && /^\d{4}-\d{2}-\d{2}$/.test(pending.asOf)) {
      const assetId = canonicalTickerFor(pending.assetId);
      const sourceCode = pending.sourceCode;
      const price = pending.price;
      const asOf = pending.asOf;
      setPrices(current => [...current.filter(item => item.portfolio !== "Main portfolio" || item.assetId !== assetId), { portfolio: "Main portfolio", assetId, price, asOf, sourceCode }]);
      setPriceForm({ assetId, price: String(price), asOf });
      setMessage(`Applied the ${assetId} close of ${money(price)} on ${asOf} to Main portfolio. No trade was created.`);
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
  try { localStorage.setItem(KEY, JSON.stringify({ transactions, prices })); } catch { /* Keep the in-memory portfolio usable if browser storage is full. */ }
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
 const allocationPriceRows=holdings.filter(h=>h.shares>0);
 const allocationSources=[...new Set(allocationPriceRows.map(h=>h.priceSource))];
 const allocationSourceLabel=allocationSources.length===1?(allocationSources[0]==="MANUAL_ENTRY"?"Entered by you":sourceName(allocationSources[0])):"Mixed sources";
 const allocationAsOf=allocationPriceRows.map(h=>h.asOf).filter((date):date is string=>Boolean(date)).sort().at(-1)??"Not available";
 const allocationChartData=useMemo(()=>weightedHoldings.filter(h=>h.marketValue!==null&&h.marketValue>0).map(h=>({name:h.assetId,value:h.marketValue??0})),[weightedHoldings]);
 const holdingsWithWeights=holdings.map(h=>({...h,weightPercent:h.shares>0&&allocation.totalMarketValue!==null&&allocation.totalMarketValue>0&&h.marketValue!==null?(h.marketValue/allocation.totalMarketValue)*100:null}));
 const totals=useMemo(()=>({invested:holdings.reduce((s,h)=>s+h.netCapital,0),dividends:holdings.reduce((s,h)=>s+h.dividends,0),marketValue:allocation.totalMarketValue,realized:holdings.reduce((s,h)=>s+h.sellProceeds,0)}),[holdings,allocation.totalMarketValue]);
 const portfolios=useMemo(()=>names.map(name=>{const rows=transactions.filter(t=>t.portfolio===name);const dividends=rows.filter(t=>t.kind==="DIVIDEND").reduce((s,t)=>s+t.price,0);const buys=rows.filter(t=>t.kind==="BUY").reduce((s,t)=>s+t.quantity*t.price+t.fees,0);const sells=rows.filter(t=>t.kind==="SELL").reduce((s,t)=>s+t.quantity*t.price-t.fees,0);return{name,transactions:rows.length,assetCount:new Set(rows.map(t=>t.assetId)).size,netInvested:buys-sells,dividends};}),[names,transactions]);
 function addTransaction(e:FormEvent){e.preventDefault();setError("");setMessage("");const q=Number(form.quantity),p=Number(form.price),fees=Number(form.fees),assetId=form.assetId.trim().toUpperCase();if(!assetId||!form.date||!Number.isFinite(q)||!Number.isFinite(p)||!Number.isFinite(fees)||q<0||p<0||fees<0){setError("Enter a valid asset ID, date, quantity, price/amount and non-negative fees.");return;}if(form.kind!=="DIVIDEND"&&(q<=0||p<=0)){setError("Buy and sell transactions require positive quantity and price.");return;}if(form.kind==="DIVIDEND"&&p<=0){setError("Dividend amount must be positive.");return;}if(form.kind==="SELL"){const available=transactions.filter(t=>t.portfolio===form.portfolio&&t.assetId===assetId).reduce((s,t)=>s+(t.kind==="BUY"?t.quantity:t.kind==="SELL"?-t.quantity:0),0);if(q>available){setError("Sale quantity exceeds recorded holdings for this asset ID. Add or correct purchase records first.");return;}}
 const row:PortfolioTransaction={id:crypto.randomUUID(),portfolio:form.portfolio.trim(),date:form.date,kind:form.kind,assetId,quantity:form.kind==="DIVIDEND"?0:q,price:p,fees,note:form.note.trim()};setTransactions(old=>[...old,row].sort((a,b)=>a.date.localeCompare(b.date)));setPortfolioName(form.portfolio.trim());setForm({...emptyForm,portfolio:form.portfolio.trim()});setMessage("Transaction recorded in this browser.");}
 function addPrice(e:FormEvent){e.preventDefault();setError("");setMessage("");const price=Number(priceForm.price),assetId=priceForm.assetId.trim().toUpperCase();if(!assetId||!Number.isFinite(price)||price<=0){setError("Enter a valid asset ID and positive observed price.");return;}const row={portfolio:filter==="All portfolios"?portfolioName:filter,assetId,price,asOf:priceForm.asOf};setPrices(old=>[...old.filter(p=>p.portfolio!==row.portfolio||p.assetId!==row.assetId),row]);setMessage("Manual valuation updated. Asset weights and valuation metrics recalculate automatically.");setPriceForm({assetId:"",price:"",asOf:today});}
 const marketTarget=filter==="All portfolios"?portfolioName:filter;
 const inScope=(portfolio:string)=>filter==="All portfolios"||portfolio===filter;
 const marketCount=transactions.filter(t=>pricedByTei(t.sourceCode)&&inScope(t.portfolio)).length;
 function notify(text:string,isError=false){if(isError){setError(text);setMessage("");}else{setMessage(text);setError("");}}
 function loadMarketPrice(){
  const quote=latestQuote(marketTicker);
  if(!quote){notify(`There is no price for ${marketTicker}.`,true);return;}
  const price=portfolioPrice(marketTarget,marketTicker,quote);
  setPrices(old=>[...old.filter(item=>item.portfolio!==marketTarget||item.assetId!==price.assetId),price]);
  notify(`${marketTicker} is now valued at its close of ${money(quote.close)} on ${quote.date}.`);
 }
 function addFromMarket(newTransactions:PortfolioTransaction[],newPrices:PortfolioPrice[]){setTransactions(old=>[...old,...newTransactions].sort((a,b)=>a.date.localeCompare(b.date)));setPrices(old=>[...old.filter(o=>!newPrices.some(n=>n.portfolio===o.portfolio&&n.assetId===o.assetId)),...newPrices]);}
 function refreshMarketPrices(){const pairs=new Map<string,{portfolio:string;assetId:string}>();for(const t of transactions)if(isListedShare(t.assetId)&&inScope(t.portfolio))pairs.set(t.portfolio+"::"+t.assetId,{portfolio:t.portfolio,assetId:t.assetId});const fresh=[...pairs.values()].flatMap(({portfolio,assetId})=>{const q=latestQuote(assetId);return q?[portfolioPrice(portfolio,assetId,q)]:[];});setPrices(old=>[...old.filter(o=>!fresh.some(n=>n.portfolio===o.portfolio&&n.assetId===o.assetId)),...fresh]);notify(`Updated ${fresh.length} price${fresh.length===1?"":"s"} to the latest close.`);}
 function removeMarketRecords(){if(!window.confirm(`Remove every transaction added at market prices${filter==="All portfolios"?" from every portfolio":" from "+filter}? Records you typed yourself stay.`))return;setTransactions(old=>old.filter(t=>!(pricedByTei(t.sourceCode)&&inScope(t.portfolio))));setPrices(old=>old.filter(p=>!(pricedByTei(p.sourceCode)&&inScope(p.portfolio))));notify("Removed the transactions added at market prices.");}
 function exportCsv(){const rows=[["portfolio","date","type","asset_id","quantity","price_or_dividend_tzs","fees_tzs","note","source"],...transactions.map(t=>[t.portfolio,t.date,t.kind,t.assetId,String(t.quantity),String(t.price),String(t.fees),t.note,t.sourceCode??""])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="tei-portfolio-transactions.csv";a.click();URL.revokeObjectURL(url);}
 return <main className="ps-shell"><header className="ps-top"><Link href="/">TEI</Link><span>TANZANIA EQUITY INTELLIGENCE</span><span>PORTFOLIO MANAGEMENT</span></header><div className="ps-content">
 <div className="ps-heading"><div><div className="ps-kicker">INVESTOR WORKSPACE</div><h1>Portfolio Management Studio</h1><p>Record transactions, monitor distributions and compare portfolio activity.</p></div><Link href="/">← Workspace</Link></div>
 <div className="ps-notice"><strong>Local workspace · not synced to an account</strong><span>Records are stored in this browser only. Use the latest market close, or enter your own price. Export regular backups; clearing browser data may erase this workspace.</span></div>
 {error?<p className="ps-error" role="alert">{error}</p>:null}{message?<p className="ps-message" role="status">{message}</p>:null}
 <ListedSharePanel portfolio={marketTarget} holdings={weightedHoldings.map(h=>({assetId:h.assetId,weightPercent:h.weightPercent}))} marketTransactionCount={marketCount} onAdd={addFromMarket} onRefreshPrices={refreshMarketPrices} onRemove={removeMarketRecords} onNotify={notify}/>
 <section className="ps-panel"><div className="ps-panel-head"><div><div className="ps-kicker">PORTFOLIO SELECTOR</div><h2>Manage portfolios</h2></div><button onClick={()=>setFilter("All portfolios")} className={filter==="All portfolios"?"ps-active":""}>All portfolios</button></div><div className="ps-portfolios">{names.map(n=><button key={n} onClick={()=>{setFilter(n);setPortfolioName(n);setForm(f=>({...f,portfolio:n}));}} className={filter===n?"ps-selected":""}>{n}<small>{transactions.filter(t=>t.portfolio===n).length} transactions</small></button>)}</div><form className="ps-new-portfolio" onSubmit={e=>{e.preventDefault();if(portfolioName.trim()){setFilter(portfolioName.trim());setForm(f=>({...f,portfolio:portfolioName.trim()}));setMessage("Portfolio selected. Add its transactions below.");}}}><label>New or selected portfolio name<input value={portfolioName} onChange={e=>setPortfolioName(e.target.value)} maxLength={60}/></label><button type="submit">Select portfolio</button></form></section>
 <section className="ps-metrics"><article><span>NET CAPITAL DEPLOYED*</span><strong>{money(totals.invested)}</strong></article><article><span>DIVIDENDS RECORDED</span><strong>{money(totals.dividends)}</strong></article><article><span>VALUED HOLDINGS</span><strong>{totals.marketValue===null?"Incomplete":money(totals.marketValue)}</strong></article><article><span>SALE PROCEEDS</span><strong>{money(totals.realized)}</strong></article></section>
 <div className="ps-grid"><section className="ps-panel"><div className="ps-kicker">TRANSACTION REGISTER</div><h2>Record an investment activity</h2><form className="ps-form" onSubmit={addTransaction}><label>Portfolio<input value={form.portfolio} onChange={e=>setForm({...form,portfolio:e.target.value})} required/></label><label>Transaction type<select value={form.kind} onChange={e=>setForm({...form,kind:e.target.value as TransactionKind})}><option value="BUY">Buy / contribution</option><option value="SELL">Sell / disposal</option><option value="DIVIDEND">Dividend received</option></select></label><label>Transaction date<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})} required/></label><label>Asset ID<input value={form.assetId} onChange={e=>setForm({...form,assetId:e.target.value})} placeholder="e.g. TBL" required/><small className="ps-field-hint">Add separate transactions for each asset ID in your portfolio.</small></label>{form.kind!=="DIVIDEND"?<label>Quantity<input type="number" min="0.000001" step="any" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})} required/></label>:null}<label>{form.kind==="DIVIDEND"?"Dividend amount (TZS)":"Unit price (TZS)"}<input type="number" min="0.000001" step="any" value={form.price} onChange={e=>setForm({...form,price:e.target.value})} required/></label><label>Fees (TZS)<input type="number" min="0" step="any" value={form.fees} onChange={e=>setForm({...form,fees:e.target.value})}/></label><label className="ps-wide">Notes<input value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="Broker, contract note reference, source…"/></label><button className="ps-primary" type="submit">Save transaction</button></form></section>
 <section className="ps-panel"><div className="ps-kicker">VALUATION INPUT</div><h2>Update an asset price</h2><p className="ps-help">Enter a price from a source you have permission to use. The as-of date is retained with the valuation.</p><form className="ps-form ps-price-form" onSubmit={addPrice}><label>Asset ID<input value={priceForm.assetId} onChange={e=>setPriceForm({...priceForm,assetId:e.target.value})} required placeholder="TBL"/></label><label>Price (TZS)<input type="number" min="0" step="any" value={priceForm.price} onChange={e=>setPriceForm({...priceForm,price:e.target.value})} required/></label><label>Price date<input type="date" value={priceForm.asOf} onChange={e=>setPriceForm({...priceForm,asOf:e.target.value})} required/></label><button className="ps-primary" type="submit">Save valuation</button></form><div className="ps-market-price-loader"><label>Use the latest close<select value={marketTicker} onChange={e=>setMarketTicker(e.target.value)}>{TICKERS.map((code)=><option key={code} value={code}>{shareLabel(code)}</option>)}</select></label><button type="button" onClick={loadMarketPrice}>Apply latest close</button><small>Values the share in {marketTarget} at its most recent closing price.</small></div></section></div>
 <section className="ps-panel"><div className="ps-panel-head"><div><div className="ps-kicker">ASSET ALLOCATION</div><h2>Portfolio weights &amp; linked metrics</h2></div><span>{weightedHoldings.length} assets</span></div><p className="ps-help ps-allocation-intro">Each weight is calculated from an asset&apos;s manually valued market value divided by the portfolio&apos;s total valued holdings. Update prices to refresh weights, market values and profit/loss estimates.</p>
 {weightedHoldings.length>0&&allocation.totalMarketValue!==null&&allocation.totalMarketValue>0?<><div className="ps-allocation-summary"><div><span>Total market value</span><strong>{money(allocation.totalMarketValue)}</strong></div><div><span>Largest holding</span><strong>{[...weightedHoldings].sort((a,b)=>(b.weightPercent??0)-(a.weightPercent??0))[0]?.assetId} · {Math.max(...weightedHoldings.map(h=>h.weightPercent??0)).toFixed(1)}%</strong></div><div><span>Estimated total P/L*</span><strong>{money(weightedHoldings.reduce((total,h)=>total+(h.returnValue??0),0))}</strong></div></div><PortfolioAllocationChart data={allocationChartData} sourceLabel={allocationSourceLabel} asOf={allocationAsOf}/><div className="ps-allocation-list" role="list" aria-label="Portfolio asset allocation by asset ID">{[...weightedHoldings].sort((a,b)=>(b.weightPercent??0)-(a.weightPercent??0)).map(h=><div className="ps-allocation-row" key={h.assetId} role="listitem"><div className="ps-allocation-label"><strong>{h.assetId}</strong><span>{money(h.marketValue??0)} · P/L {money(h.returnValue??0)}</span><b>{(h.weightPercent??0).toFixed(1)}%</b></div><div className="ps-allocation-track" role="progressbar" aria-label={`${h.assetId} portfolio weight`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number((h.weightPercent??0).toFixed(1))}><span style={{width:`${h.weightPercent??0}%`}}/></div></div>)}</div></>:<p className="ps-empty">{weightedHoldings.length===0?"Add purchase records and prices for multiple assets to see portfolio weights.":"Add a manual price for every current asset to calculate complete portfolio weights."}</p>}
 <div className="ps-related-tools"><span>Enter these asset IDs and weights in:</span><Link href="/portfolio-risk">Portfolio risk &amp; stress</Link><span>See the efficient frontier, concentration and correlation:</span><Link href="/portfolio-analytics">Portfolio analytics</Link><span>Review dated cash-flow results in:</span><Link href="/portfolio-returns">Portfolio returns</Link></div><p className="ps-footnote">* Indicative P/L uses recorded transactions, current manual prices and recorded dividends. Weights are unavailable until every current holding has a price. These figures are not audited returns or investment advice.</p></section>
 <section className="ps-panel"><div className="ps-panel-head"><div><div className="ps-kicker">HOLDINGS & PERFORMANCE</div><h2>{filter==="All portfolios"?"Consolidated holdings":filter+" holdings"}</h2></div><span>{holdings.length} positions</span></div><div className="ps-table-scroll"><table><thead><tr><th>Portfolio</th><th>Asset ID</th><th>Shares</th><th>Weight</th><th>Net capital</th><th>Dividend</th><th>Valuation price</th><th>Market value</th><th>Total P/L*</th></tr></thead><tbody>{holdingsWithWeights.map(h=><tr key={h.portfolio+h.assetId}><td>{h.portfolio}</td><td><strong>{h.assetId}</strong></td><td>{h.shares.toLocaleString("en-TZ")}</td><td>{h.weightPercent===null?"Incomplete":`${h.weightPercent.toFixed(1)}%`}</td><td>{money(h.netCapital)}</td><td>{money(h.dividends)}</td><td>{h.marketPrice===null?"—":money(h.marketPrice)}<small>{h.asOf??"No price recorded"} · {h.priceSource==="MANUAL_ENTRY"?"Entered by you":sourceName(h.priceSource)}</small></td><td>{h.marketValue===null?"—":money(h.marketValue)}</td><td>{h.returnValue===null?"Awaiting price":money(h.returnValue)}</td></tr>)}</tbody></table></div>{holdings.length===0?<p className="ps-empty">No transactions yet. Record a purchase, sale or dividend to create holdings.</p>:null}<p className="ps-footnote">* Indicative unrealized result = manually valued holdings less net recorded capital plus dividends. It is not a tax calculation or audited return. Use the Money-weighted Returns module for dated cash-flow XIRR.</p></section>
 <section className="ps-panel"><div className="ps-panel-head"><div><div className="ps-kicker">PORTFOLIO COMPARISON</div><h2>Compare portfolio records</h2></div><span>{portfolios.length} portfolios</span></div><div className="ps-table-scroll"><table><thead><tr><th>Portfolio</th><th>Transactions</th><th>Asset IDs</th><th>Net capital</th><th>Dividends</th></tr></thead><tbody>{portfolios.map(p=><tr key={p.name}><td><strong>{p.name}</strong></td><td>{p.transactions}</td><td>{p.assetCount}</td><td>{money(p.netInvested)}</td><td>{money(p.dividends)}</td></tr>)}</tbody></table></div><p className="ps-footnote">Comparison uses recorded transactions only. It does not rank investment performance without complete dated cash flows and valuations.</p></section>
 <section className="ps-panel"><div className="ps-panel-head"><div><div className="ps-kicker">AUDITABLE REGISTER</div><h2>Transaction history</h2></div><button onClick={exportCsv} disabled={!transactions.length}>Export CSV</button></div><div className="ps-table-scroll"><table><thead><tr><th>Date</th><th>Portfolio</th><th>Type</th><th>Asset ID</th><th>Quantity</th><th>Price / amount</th><th>Fees</th><th>Notes</th><th></th></tr></thead><tbody>{[...visible].reverse().map(t=><tr key={t.id}><td>{t.date}</td><td>{t.portfolio}</td><td><span className="ps-kind">{t.kind}</span></td><td>{t.assetId}</td><td>{t.quantity||"—"}</td><td>{money(t.price)}</td><td>{money(t.fees)}</td><td>{t.note||"—"}</td><td><button className="ps-delete" onClick={()=>setTransactions(old=>old.filter(x=>x.id!==t.id))} aria-label={"Delete "+t.kind+" "+t.assetId}>Delete</button></td></tr>)}</tbody></table></div>{visible.length===0?<p className="ps-empty">No transactions recorded for this portfolio.</p>:null}</section>
 <footer className="ps-footer"><span>{loaded?transactions.length+" locally saved transactions":"Loading local records…"}</span><span>Local browser storage · CSV export available</span></footer>
 </div></main>;
}
