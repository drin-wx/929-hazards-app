// Earthquake relay for Vercel: the browser asks your own website (HTTPS, same domain),
// and this function fetches the feed from the HTTP source.
// Must be in the "api" folder at the ROOT of the deployed website.
const SOURCE = process.env.EARTHQUAKE_SOURCE_URL || "http://88.198.37.107:4187/phivolcs/data/earthquake/";

export default {
  async fetch() {
    try {
      const res = await fetch(SOURCE, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error("Source returned HTTP " + res.status);
      const text = await res.text();
      JSON.parse(text); // never pass on an error page as data
      return new Response(text, {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=60" }
      });
    } catch (e) {
      console.error("earthquake relay:", e);
      return new Response(JSON.stringify({ message: "The earthquake source could not be read." }), {
        status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
      });
    }
  }
};
