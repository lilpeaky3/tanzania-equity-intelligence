/** Unit tests read the same bundled feed that previews use. */
import snapshot from "./src/data/market-snapshot.json";
import { loadMarket, type MarketFeed } from "./src/features/market-data/market-data";

loadMarket(snapshot as unknown as MarketFeed);
