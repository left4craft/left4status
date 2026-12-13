package org.left4craft.status;

import java.time.Duration;
import java.util.Map;

public record TickSample(long captured, int players, double tps, double mspt) {
    public Map<String,Object> report(long now) {
        if (now - captured > Duration.ofSeconds(20).toNanos()) return Map.of("state", "stalled");
        return Map.of("state", "ready", "players", players, "tps", Math.min(20.0, tps), "mspt", mspt);
    }
}
