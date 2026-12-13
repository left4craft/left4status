package org.left4craft.status;

import com.google.gson.Gson;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** The sender owns a single worker. Game threads only hand off immutable samples. */
public final class Reporter implements AutoCloseable {
    private static final Gson JSON = new Gson();
    private final URI endpoint;
    private final String server;
    private final String token;
    private final Consumer<String> warn;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final AtomicLong lastTime = new AtomicLong();
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(
        Thread.ofPlatform().daemon().name("left4status").factory());

    public static Properties load(Path dir, String defaultId) throws IOException {
        Files.createDirectories(dir);
        Path file = dir.resolve("status.properties");
        if (Files.notExists(file)) {
            Files.writeString(file, "server-id=" + defaultId + "\nendpoint=\nsecret-env=LEFT4STATUS_SECRET\n"
                + "interval-seconds=30\nbackends=hub:hub,survival:survival,creative:creative,partygames:partygames\n");
        }
        Properties settings = new Properties();
        try (var reader = Files.newBufferedReader(file)) { settings.load(reader); }
        return settings;
    }

    public Reporter(Properties settings, Consumer<String> warn) {
        this.warn = warn;
        server = settings.getProperty("server-id", "").trim();
        endpoint = URI.create(settings.getProperty("endpoint", "").trim());
        token = System.getenv(settings.getProperty("secret-env", "LEFT4STATUS_SECRET").trim());
        if (!server.matches("[a-z0-9_-]{1,40}") || !"https".equals(endpoint.getScheme())
                || endpoint.getHost() == null || !"/v1/heartbeat".equals(endpoint.getPath())
                || token == null || token.length() < 32) {
            throw new IllegalArgumentException("Set server-id, HTTPS endpoint ending in /v1/heartbeat and secret environment variable");
        }
    }

    public void start(Properties settings, Supplier<Map<String, Object>> source) {
        int seconds = Integer.parseInt(settings.getProperty("interval-seconds", "30"));
        if (seconds < 10 || seconds > 30) throw new IllegalArgumentException("Use a 10–30 second interval");
        worker.scheduleWithFixedDelay(() -> {
            try { send(source.get()); }
            catch (Exception e) { warn.accept("Heartbeat failed (" + e.getClass().getSimpleName() + ")"); }
        }, 1, seconds, TimeUnit.SECONDS);
    }

    static String sign(String body, String token) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(token.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }

    static double heapPercent() {
        var heap = java.lang.management.ManagementFactory.getMemoryMXBean().getHeapMemoryUsage();
        long limit = heap.getMax() > 0 ? heap.getMax() : heap.getCommitted();
        return limit > 0 ? 100.0 * heap.getUsed() / limit : 0.0;
    }

    private void send(Map<String, Object> values) throws Exception {
        var sample = new LinkedHashMap<>(values);
        sample.put("heapPercent", heapPercent());
        sample.put("server", server);
        sample.put("version", 1);
        sample.put("timestamp", lastTime.updateAndGet(t -> Math.max(t + 1, System.currentTimeMillis())));
        String body = JSON.toJson(sample);
        var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(5))
            .header("Content-Type", "application/json").header("X-Left4Status-Signature", sign(body, token))
            .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        int result = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        if (result != 204 && result != 409) warn.accept("Heartbeat rejected (HTTP " + result + ")");
    }

    @Override public void close() {
        worker.execute(() -> {
            try { send(Map.of("state", "stopped")); }
            catch (Exception ignored) { /* missed heartbeats still expire remotely */ }
            finally { http.shutdown(); }
        });
        worker.shutdown();
    }
}
