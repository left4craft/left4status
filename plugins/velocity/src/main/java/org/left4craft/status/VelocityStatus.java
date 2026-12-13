package org.left4craft.status;

import com.google.inject.Inject;
import com.velocitypowered.api.event.Subscribe;
import com.velocitypowered.api.event.proxy.ProxyInitializeEvent;
import com.velocitypowered.api.event.proxy.ProxyShutdownEvent;
import com.velocitypowered.api.plugin.Plugin;
import com.velocitypowered.api.plugin.annotation.DataDirectory;
import com.velocitypowered.api.proxy.ProxyServer;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;

@Plugin(id = "left4status", name = "Left4Status", version = "3.0.0")
public final class VelocityStatus {
    private final ProxyServer proxy;
    private final Path directory;
    private final Logger logger;
    private final Map<String,String> targets = new HashMap<>();
    private Reporter reporter;

    @Inject public VelocityStatus(ProxyServer proxy, @DataDirectory Path directory, Logger logger) {
        this.proxy = proxy;
        this.directory = directory;
        this.logger = logger;
    }

    @Subscribe public void start(ProxyInitializeEvent event) {
        try {
            var settings = Reporter.load(directory, "proxy");
            for (String entry : settings.getProperty("backends", "").split(",")) {
                String[] pair = entry.trim().split(":", 2);
                if (pair.length != 2 || proxy.getServer(pair[1]).isEmpty()) {
                    logger.warn("Skipping unknown backend mapping {}", entry);
                    continue;
                }
                targets.put(pair[0], pair[1]);
            }
            reporter = new Reporter(settings, logger::warn);
            reporter.start(settings, this::sample);
        } catch (Exception e) {
            logger.warn("Check Left4Status status.properties and environment. {}", e.getClass().getSimpleName());
        }
    }

    private Map<String,Object> sample() {
        Map<String, CompletableFuture<Boolean>> checks = new HashMap<>();
        targets.forEach((id, name) -> proxy.getServer(name).ifPresent(server ->
            checks.put(id, server.ping().thenApply(p -> true)
                .completeOnTimeout(false, 4, TimeUnit.SECONDS).exceptionally(e -> false))));
        Map<String, Boolean> results = new HashMap<>();
        checks.forEach((id, check) -> results.put(id, check.join()));
        return Map.of("state", "ready", "players", proxy.getPlayerCount(), "backends", results);
    }

    @Subscribe public void stop(ProxyShutdownEvent event) {
        if (reporter != null) reporter.close();
    }
}
