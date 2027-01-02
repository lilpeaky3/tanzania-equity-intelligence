import { Activity, BookOpen, Building2, Calculator, ChartNoAxesCombined, Database, FileText, FlaskConical, Landmark, LayoutDashboard, Percent, Table2, Wallet, Wrench, type LucideIcon } from "lucide-react";

/**
 * The one menu of TEI. The side bar, the tabs under the page header, the search box and the home
 * dashboard (through /tei-menu.js) are all built from it.
 *
 * A group says where its figures come from: prices that TEI fills in, or figures the person
 * types. An entry holds every page that does the same kind of work, and those pages become tabs.
 */
export interface MenuPage {
  label: string;
  sw: string;
  href: string;
  /** A section of the home dashboard. Its address is /?view=name. */
  view?: string;
}
export interface MenuEntry {
  label: string;
  sw: string;
  icon: LucideIcon;
  /** The matching drawing in the home dashboard. */
  drawing: string;
  pages: MenuPage[];
}
export interface MenuGroup {
  label: string;
  sw: string;
  note: string;
  noteSw: string;
  /** True when TEI fills in the prices. These pages also show the price belt. */
  market: boolean;
  entries: MenuEntry[];
}

const section = (view: string, label: string, sw: string): MenuPage => ({ label, sw, href: `/?view=${view}`, view });
const page = (href: string, label: string, sw: string): MenuPage => ({ label, sw, href });

export const navigationGroups: MenuGroup[] = [
  {
    label: "Market data", sw: "Data za soko", note: "Prices filled in by TEI", noteSw: "TEI inajaza bei", market: true,
    entries: [
      { label: "Dashboard", sw: "Dashibodi", icon: LayoutDashboard, drawing: "overview", pages: [
        { label: "Overview", sw: "Muhtasari", href: "/", view: "overview" },
        section("market", "Sectors", "Sekta"),
        section("equities", "Equities", "Hisa"),
        section("fixed-income", "Bonds", "Hatifungani"),
      ] },
      { label: "Prices and history", sw: "Bei na historia", icon: Table2, drawing: "equities", pages: [
        page("/market-data", "Market data", "Data za soko"),
        page("/market-intelligence", "Market Intelligence Centre", "Kituo cha taarifa za soko"),
      ] },
      { label: "Investor tools", sw: "Zana za mwekezaji", icon: Wrench, drawing: "market", pages: [page("/investor-tools", "Investor tools", "Zana za mwekezaji")] },
      { label: "Recommendations", sw: "Mapendekezo", icon: ChartNoAxesCombined, drawing: "check", pages: [
        page("/recommendations", "Recommendation Center", "Kituo cha mapendekezo"),
        section("signals", "Quick signals", "Ishara za haraka"),
      ] },
      { label: "Portfolio", sw: "Jalada", icon: Wallet, drawing: "portfolio", pages: [
        page("/portfolio-studio", "My holdings", "Mali zangu"),
        page("/portfolio-analytics", "Analytics", "Uchambuzi"),
        page("/portfolio-risk", "Risk", "Hatari"),
        section("portfolio", "Allocation", "Mgao"),
        section("risk", "Rebalancing", "Kusawazisha"),
      ] },
    ],
  },
  {
    label: "Calculators", sw: "Vikokotoo", note: "You enter the figures", noteSw: "Wewe unaweka takwimu", market: false,
    entries: [
      { label: "Valuation", sw: "Uthamini", icon: Calculator, drawing: "valuation", pages: [
        page("/valuation-studio", "Valuation Studio", "Studio ya uthamini"),
        page("/cost-of-capital", "Cost of capital", "Gharama ya mtaji"),
        section("valuation", "Quick valuation", "Uthamini wa haraka"),
      ] },
      { label: "Bonds and Treasury", sw: "Dhamana za Serikali", icon: Landmark, drawing: "bonds", pages: [
        page("/treasury-calculator", "Treasury calculator", "Kikokotoo cha dhamana za Serikali"),
        page("/fixed-income", "Bond calculator", "Kikokotoo cha hatifungani"),
      ] },
      { label: "Returns and risk", sw: "Mapato na hatari", icon: Percent, drawing: "market", pages: [
        page("/portfolio-returns", "Portfolio returns", "Mapato ya jalada"),
        page("/portfolio-model", "Portfolio model", "Modeli ya jalada"),
        page("/financial-metrics", "Performance and risk", "Matokeo na hatari"),
        page("/equity-liquidity", "Liquidity", "Ukwasi"),
      ] },
      { label: "Financial statements", sw: "Taarifa za fedha", icon: Activity, drawing: "valuation", pages: [section("statements", "Financial statements", "Taarifa za fedha")] },
      { label: "Statistics lab", sw: "Maabara ya takwimu", icon: FlaskConical, drawing: "research", pages: [page("/academic-research", "Statistics lab", "Maabara ya takwimu")] },
    ],
  },
  {
    label: "Research", sw: "Utafiti", note: "Company reports and your notes", noteSw: "Ripoti za kampuni na hoja zako", market: false,
    entries: [
      { label: "Companies", sw: "Kampuni", icon: Building2, drawing: "research", pages: [
        page("/company-research", "Company analysis", "Uchambuzi wa kampuni"),
        page("/equity-screener", "Stock screener", "Kichujio cha hisa"),
      ] },
      { label: "Reports and notes", sw: "Ripoti na hoja", icon: FileText, drawing: "research", pages: [
        page("/issuer-reports", "Company reports", "Ripoti za kampuni"),
        page("/research-report", "Write a report", "Andika ripoti"),
        page("/thesis-ledger", "Thesis ledger", "Daftari la hoja"),
      ] },
    ],
  },
  {
    label: "Learn and about", sw: "Jifunze na kuhusu", note: "Lessons and data sources", noteSw: "Masomo na vyanzo vya data", market: false,
    entries: [
      { label: "Lessons", sw: "Masomo", icon: BookOpen, drawing: "learning", pages: [
        section("learning", "Lessons", "Masomo"),
        section("research", "Research notes", "Dondoo za utafiti"),
      ] },
      { label: "Data and evidence", sw: "Data na ushahidi", icon: Database, drawing: "info", pages: [
        page("/data-sources", "Data sources", "Vyanzo vya data"),
        page("/evidence", "Evidence and readiness", "Ushahidi na utayari"),
        section("evidence", "Imports and saved runs", "Faili na hesabu ulizohifadhi"),
        page("/user-test", "Help test TEI", "Saidia kujaribu TEI"),
      ] },
    ],
  },
];

export interface Place { group: MenuGroup; entry: MenuEntry; page: MenuPage }

/** Every page with the entry and group it belongs to, in menu order. */
export const places: Place[] = navigationGroups.flatMap((group) => group.entries.flatMap((entry) => entry.pages.map((page) => ({ group, entry, page }))));

/** Where an address sits in the menu. Dashboard sections are not asked for here: they show their own menu. */
export const placeOf = (pathname: string): Place | undefined =>
  places.find(({ page }) => !page.view && (pathname === page.href || pathname.startsWith(`${page.href}/`)));
