import {
  Activity,
  BarChart3,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  ClipboardCheck,
  Database,
  FileText,
  FlaskConical,
  Landmark,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { pageIsOn } from "@/config/sample-data";

const everyGroup = [
  {
    label: "Overview", sw: "Muhtasari",
    items: [
      { label: "Dashboard", sw: "Dashibodi", href: "/", icon: Activity },
    ],
  },
  {
    label: "Markets", sw: "Masoko",
    items: [
      { label: "Market Intelligence Centre", sw: "Kituo cha taarifa za soko", href: "/market-intelligence", icon: ChartNoAxesCombined },
      { label: "Data sources", sw: "Vyanzo vya data", href: "/data-sources", icon: Database },
      { label: "DSE Data Sandbox", sw: "Data za majaribio za DSE", href: "/market-data-sandbox", icon: FlaskConical },
      { label: "Investor Tools", sw: "Zana za mwekezaji", href: "/investor-tools", icon: BarChart3 },
      { label: "Stock Screener", sw: "Kichujio cha hisa", href: "/equity-screener", icon: Search },
      { label: "Bond calculation", sw: "Hesabu za hatifungani", href: "/fixed-income", icon: Landmark },
      { label: "Treasury calculator", sw: "Kikokotoo cha dhamana za Serikali", href: "/treasury-calculator", icon: Landmark },
      { label: "Equity liquidity", sw: "Ukwasi wa hisa", href: "/equity-liquidity", icon: Activity },
    ],
  },
  {
    label: "Research", sw: "Utafiti",
    items: [
      { label: "Issuer Reports", sw: "Ripoti za kampuni", href: "/issuer-reports", icon: Building2 },
      { label: "Company Analysis", sw: "Uchambuzi wa kampuni", href: "/company-research", icon: Building2 },
      { label: "Investment Recommendations", sw: "Mapendekezo ya uwekezaji", href: "/recommendations", icon: ChartNoAxesCombined },
      { label: "Research Report Generator", sw: "Tengeneza ripoti ya utafiti", href: "/research-report", icon: FileText },
      { label: "Thesis Ledger", sw: "Daftari la hoja", href: "/thesis-ledger", icon: FileText },
    ],
  },
  {
    label: "Portfolio", sw: "Jalada",
    items: [
      { label: "Portfolio Management", sw: "Usimamizi wa jalada", href: "/portfolio-studio", icon: Wallet },
      { label: "Portfolio Risk", sw: "Hatari ya jalada", href: "/portfolio-risk", icon: Wallet },
      { label: "Portfolio Analytics", sw: "Uchambuzi wa jalada", href: "/portfolio-analytics", icon: BarChart3 },
      { label: "Portfolio Returns", sw: "Mapato ya jalada", href: "/portfolio-returns", icon: Activity },
      { label: "Performance & Risk Metrics", sw: "Vipimo vya matokeo na hatari", href: "/financial-metrics", icon: BarChart3 },
    ],
  },
  {
    label: "Valuation Studio", sw: "Uthamini",
    items: [
      { label: "DCF Valuation", sw: "Uthamini wa DCF", href: "/valuation-studio?method=dcf", icon: Calculator },
      { label: "Dividend Discount Model", sw: "Modeli ya gawio", href: "/valuation-studio?method=ddm", icon: Calculator },
      { label: "Relative Valuation", sw: "Uthamini wa kulinganisha", href: "/valuation-studio?method=relative", icon: BarChart3 },
      { label: "Asset-Based Valuation", sw: "Uthamini wa mali", href: "/valuation-studio?method=asset-based", icon: Landmark },
      { label: "Internal Rate of Return", sw: "Kiwango cha ndani cha mapato", href: "/valuation-studio?method=irr", icon: Activity },
      { label: "Cost of Capital", sw: "Gharama ya mtaji", href: "/cost-of-capital", icon: Calculator },
      { label: "Valuation History", sw: "Historia ya uthamini", href: "/valuation-studio?method=history", icon: FileText },
      { label: "Sensitivity & Scenario", sw: "Hali tofauti", href: "/valuation-studio?method=sensitivity", icon: FlaskConical },
    ],
  },
  {
    label: "Learning", sw: "Kujifunza",
    items: [
      { label: "Learning Centre", sw: "Kituo cha kujifunza", href: "/academic-research", icon: FlaskConical },
      { label: "Evidence and readiness", sw: "Ushahidi na utayari", href: "/evidence", icon: ShieldCheck },
      { label: "Help test TEI", sw: "Saidia kujaribu TEI", href: "/user-test", icon: ClipboardCheck },
    ],
  },
];

/** The menu without pages that sample data being off has removed. */
export const navigationGroups = everyGroup
  .map((group) => ({ ...group, items: group.items.filter((item) => pageIsOn(item.href)) }))
  .filter((group) => group.items.length);

export const navigation = navigationGroups.flatMap((group) => group.items);
