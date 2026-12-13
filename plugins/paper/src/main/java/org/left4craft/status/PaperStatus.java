package org.left4craft.status;

import java.util.Map;
import org.bukkit.plugin.java.JavaPlugin;

public final class PaperStatus extends JavaPlugin {
    private volatile TickSample latest;
    private Reporter reporter;

    @Override public void onEnable() {
        try {
            var settings = Reporter.load(getDataFolder().toPath(), "");
            reporter = new Reporter(settings, getLogger()::warning);
            getServer().getScheduler().runTaskTimer(this, () -> {
                var server = getServer();
                latest = new TickSample(System.nanoTime(), server.getOnlinePlayers().size(),
                    server.getTPS()[0], server.getAverageTickTime());
            }, 1L, 20L);
            reporter.start(settings, () -> {
                TickSample current = latest;
                return current == null ? Map.of("state", "starting") : current.report(System.nanoTime());
            });
        } catch (Exception e) {
            getLogger().warning("Left4Status disabled. Check status.properties and environment. " + e.getClass().getSimpleName());
            getServer().getPluginManager().disablePlugin(this);
        }
    }

    @Override public void onDisable() {
        if (reporter != null) reporter.close();
    }
}
