const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const svc = require(path.resolve(__dirname, "../dist/services/trendsService.js"));

  // 1. Offline parser & headline normalization checks
  const norm = svc.normalizeGoogleNewsHeadline(
    "Patna Metro Phase 2 approved - The Hindu",
    ""
  );
  assert.equal(norm.headline, "Patna Metro Phase 2 approved");
  assert.equal(norm.source, "The Hindu");

  const localParsed = await svc.parseRssFeedItems(
    `<rss version="2.0"><channel><item>
      <title>Bihar IT Policy 2026 Launched - Times of India</title>
      <link>https://news.google.com/rss/articles/1</link>
      <pubDate>Tue, 23 Dec 2026 06:00:00 GMT</pubDate>
    </item></channel></rss>`,
    "google-search",
    "Google News"
  );
  assert.equal(localParsed.length, 1);
  assert.equal(localParsed[0].headline, "Bihar IT Policy 2026 Launched");
  assert.equal(localParsed[0].source, "Times of India");

  const indiaParsed = await svc.parseIndiaTrendsXml(
    `<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss"><channel><item>
      <title>Bihar Exam</title>
      <ht:approx_traffic>50K+</ht:approx_traffic>
      <link>https://trends.google.com/trending/rss?geo=IN</link>
      <pubDate>Tue, 23 Dec 2026 05:00:00 GMT</pubDate>
      <ht:news_item>
        <ht:news_item_title>Result declared online</ht:news_item_title>
        <ht:news_item_url>https://example.com/1</ht:news_item_url>
        <ht:news_item_source>NDTV</ht:news_item_source>
      </ht:news_item>
    </item></channel></rss>`
  );
  assert.equal(indiaParsed.length, 1);
  assert.equal(indiaParsed[0].approxTraffic, "50K+");
  assert.equal(indiaParsed[0].newsItems[0].source, "NDTV");
  console.log("UNIT_PARSER_OK");

  // 2. Live /api/trends/local?area=Bihar&lang=en&window=1d verification
  const first = await svc.fetchLocalTrends({
    area: "Bihar",
    lang: "en",
    window: "1d",
  });
  console.log(
    JSON.stringify(
      {
        mode: "live_local_bihar",
        area: first.area,
        lang: first.lang,
        window: first.window,
        count: first.items.length,
        cached: first.cached,
        warnings: first.warnings,
        sample: first.items.slice(0, 2),
      },
      null,
      2
    )
  );

  if (first.items.length > 0) {
    const second = await svc.fetchLocalTrends({
      area: "Bihar",
      lang: "en",
      window: "1d",
    });
    assert.equal(second.cached, true);
    console.log("CACHE_HIT_OK");

    const indiaLive = await svc.fetchIndiaTrends();
    console.log(
      JSON.stringify(
        {
          mode: "live_india_trends",
          count: indiaLive.items.length,
          warnings: indiaLive.warnings,
          sample: indiaLive.items.slice(0, 2).map((x) => ({
            keyword: x.keyword,
            approxTraffic: x.approxTraffic,
            newsCount: x.newsItems.length,
          })),
        },
        null,
        2
      )
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
