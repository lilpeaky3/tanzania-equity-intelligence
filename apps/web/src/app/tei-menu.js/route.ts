import { navigationGroups } from "@/components/navigation";

export const dynamic = "force-static";

/** The home dashboard is a plain HTML page, so it reads the shared menu as a script. */
export function GET() {
  const menu = navigationGroups.map(({ entries, ...group }) => ({ ...group, entries: entries.map(({ label, sw, drawing, pages }) => ({ label, sw, drawing, pages })) }));
  return new Response(`window.TEI_MENU = ${JSON.stringify(menu).replaceAll("<", "\\u003c")};\n`, {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, s-maxage=3600" },
  });
}
