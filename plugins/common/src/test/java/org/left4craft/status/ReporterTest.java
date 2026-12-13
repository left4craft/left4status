package org.left4craft.status;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ReporterTest {
    @Test void heapSampleIsValid() {
        double used = Reporter.heapPercent();
        assertTrue(used >= 0 && used <= 100);
    }
    @Test void hmacMatchesTestVector() throws Exception {
        assertEquals("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
            Reporter.sign("The quick brown fox jumps over the lazy dog", "key"));
    }
    @Test void stalledGameDoesNotSendHealthySamples() {
        var sample = new TickSample(1L, 5, 20.01, 12.4);
        assertEquals(20.0, sample.report(2L).get("tps"));
        assertEquals("stalled", sample.report(21_000_000_000L).get("state"));
    }
}
