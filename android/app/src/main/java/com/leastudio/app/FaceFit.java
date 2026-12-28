package com.leastudio.app;

/**
 * Pose le visage d'une photo de référence sur une image générée. Calcul pur sur des tableaux de pixels ARGB
 * (testable sans Android).
 *
 * Avant, le visage était collé à la seule distance entre les yeux : photo de profil penchée ou de trois quarts,
 * il sortait trop grand, de travers, avec un disque visible autour. Ici on cherche d'abord l'échelle, l'inclinaison
 * et le décalage qui font coïncider les traits (sourcils, yeux, nez, bouche) des deux visages ; s'ils ne coïncident
 * pas (poses trop différentes), on ne colle rien.
 *
 * Un visage = { x, y, d } : milieu des yeux et distance entre les yeux, en pixels de l'image.
 */
final class FaceFit {
    private FaceFit() {}

    /** Ressemblance minimale (corrélation 0..1) des deux visages une fois superposés. */
    static final double MIN = 0.67;
    private static final int N = 96, GW = 28, GH = 36;
    private static final double SPAN = 2.6; // la vignette couvre ±2,6 distances d'yeux

    /** Vignette grise N×N centrée sur le milieu des yeux, moyenne des pixels de chaque case. */
    private static float[] thumb(int[] px, int w, int h, float[] f) {
        float[] out = new float[N * N];
        double cell = 2 * SPAN * f[2] / N;
        int half = Math.max(0, (int) Math.round(cell * 0.9));
        for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
            int cx = (int) Math.round(f[0] + (i + 0.5) * cell - SPAN * f[2]), cy = (int) Math.round(f[1] + (j + 0.5) * cell - SPAN * f[2]);
            double s = 0; int n = 0, step = Math.max(1, half / 3);
            for (int y = cy - half; y <= cy + half; y += step) for (int x = cx - half; x <= cx + half; x += step) {
                int p = px[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
                s += 0.299 * ((p >> 16) & 255) + 0.587 * ((p >> 8) & 255) + 0.114 * (p & 255); n++;
            }
            out[j * N + i] = (float) (s / n);
        }
        return out;
    }

    private static double at(float[] t, double x, double y) {
        double u = (x + SPAN) / (2 * SPAN) * N - 0.5, v = (y + SPAN) / (2 * SPAN) * N - 0.5;
        u = Math.max(0, Math.min(N - 1.001, u)); v = Math.max(0, Math.min(N - 1.001, v));
        int i = (int) u, j = (int) v; double a = u - i, b = v - j;
        return (t[j * N + i] * (1 - a) + t[j * N + i + 1] * a) * (1 - b) + (t[(j + 1) * N + i] * (1 - a) + t[(j + 1) * N + i + 1] * a) * b;
    }

    /** { ressemblance, échelle, angle, décalage x, décalage y } de la référence par rapport au visage de l'image. */
    static double[] fit(int[] tp, int tw, int th, float[] t, int[] rp, int rw, int rh, float[] r) {
        float[] T = thumb(tp, tw, th, t), R = thumb(rp, rw, rh, r);
        double[] gx = new double[GW * GH], gy = new double[GW * GH], a = new double[GW * GH];
        int n = 0; double ma = 0;
        for (int j = 0; j < GH; j++) for (int i = 0; i < GW; i++) {
            double x = -1 + 2.0 * i / (GW - 1), y = -0.5 + 2.1 * j / (GH - 1), e = x / 1.05, f = (y - 0.55) / 1.15;
            if (e * e + f * f > 1) continue;
            gx[n] = x; gy[n] = y; a[n] = at(T, x, y); ma += a[n]; n++;
        }
        ma /= n; double saa = 1e-6;
        for (int k = 0; k < n; k++) { a[k] -= ma; saa += a[k] * a[k]; }
        double[] best = { -1, 1, 0, 0, 0 };
        final double[] S = { 0.86, 0.93, 1, 1.07, 1.15, 1.24 }, D = { -0.16, -0.08, 0, 0.08, 0.16 };
        for (int g = -30; g <= 30; g += 6) {
            double c = Math.cos(Math.toRadians(g)), s = Math.sin(Math.toRadians(g));
            for (double sc : S) for (double dx : D) for (double dy : D) {
                double sb = 0, sbb = 0, sab = 0;
                for (int k = 0; k < n; k++) {
                    double u = (gx[k] + dx) * sc, v = (gy[k] + dy) * sc, b = at(R, c * u - s * v, s * u + c * v);
                    sb += b; sbb += b * b; sab += a[k] * b;
                }
                double q = sab / Math.sqrt(saa * Math.max(1e-6, sbb - sb * sb / n));
                if (q > best[0]) best = new double[] { q, sc, Math.toRadians(g), dx, dy };
            }
        }
        return best;
    }

    /** Visage posé dans `tp` (modifié sur place) ; faux si les deux visages ne se superposent pas assez bien. */
    static boolean paste(int[] tp, int tw, int th, float[] t, int[] rp, int rw, int rh, float[] r) {
        if (t == null || r == null || t[2] < 4 || r[2] < 4) return false;
        double[] m = fit(tp, tw, th, t, rp, rw, rh, r);
        // Inclinaison au bout de la recherche : profil ou tête très penchée, les traits ne se superposent pas vraiment
        if (m[0] < MIN || Math.abs(m[2]) > Math.toRadians(27)) return false;
        final double RX = 1.18, RY = 1.42, CY = 0.40, SOLID = 0.6, d = t[2], c = Math.cos(m[2]), s = Math.sin(m[2]);
        int x0 = Math.max(0, (int) Math.floor(t[0] - RX * d)), x1 = Math.min(tw - 1, (int) Math.ceil(t[0] + RX * d));
        int y0 = Math.max(0, (int) Math.floor(t[1] + (CY - RY) * d)), y1 = Math.min(th - 1, (int) Math.ceil(t[1] + (CY + RY) * d));
        int w = x1 - x0 + 1, h = y1 - y0 + 1;
        if (w < 8 || h < 8) return false;
        float[] al = new float[w * h], P = new float[w * h * 3];
        double[] mp = new double[3], sp = new double[3], mt = new double[3], st = new double[3];
        int n = 0;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            int i = y * w + x;
            double X = (x + x0 - t[0]) / d, Y = (y + y0 - t[1]) / d, e = X / RX, f = (Y - CY) / RY, q = Math.sqrt(e * e + f * f);
            double k = q <= SOLID ? 1 : q >= 1 ? 0 : (1 - q) / (1 - SOLID);
            double u = (X + m[3]) * m[1], v = (Y + m[4]) * m[1];
            double rx = r[0] + r[2] * (c * u - s * v), ry = r[1] + r[2] * (s * u + c * v);
            if (rx < 0 || ry < 0 || rx > rw - 1.001 || ry > rh - 1.001) k = 0; // hors de la photo de référence
            al[i] = (float) (k * k * (3 - 2 * k));
            if (k <= 0) continue;
            int ix = (int) rx, iy = (int) ry; double ax = rx - ix, ay = ry - iy;
            int p00 = rp[iy * rw + ix], p10 = rp[iy * rw + ix + 1], p01 = rp[(iy + 1) * rw + ix], p11 = rp[(iy + 1) * rw + ix + 1], tq = tp[(y + y0) * tw + x + x0];
            boolean in = al[i] > 0.5; if (in) n++;
            for (int z = 0; z < 3; z++) {
                int sh = 16 - 8 * z;
                double pv = (((p00 >> sh) & 255) * (1 - ax) + ((p10 >> sh) & 255) * ax) * (1 - ay) + (((p01 >> sh) & 255) * (1 - ax) + ((p11 >> sh) & 255) * ax) * ay;
                P[i * 3 + z] = (float) pv;
                if (in) { int tv = (tq >> sh) & 255; mp[z] += pv; sp[z] += pv * pv; mt[z] += tv; st[z] += tv * tv; }
            }
        }
        if (n < 16) return false;
        double[] g = new double[3];
        for (int z = 0; z < 3; z++) {
            mp[z] /= n; mt[z] /= n;
            g[z] = Math.max(0.7, Math.min(1.4, Math.sqrt(Math.max(1, st[z] / n - mt[z] * mt[z])) / Math.sqrt(Math.max(1, sp[z] / n - mp[z] * mp[z]))));
        }
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            int i = y * w + x, o = (y + y0) * tw + x + x0; float k = al[i];
            if (k <= 0) continue;
            int tq = tp[o], out = 0xFF;
            for (int z = 0; z < 3; z++) {
                int tv = (tq >> (16 - 8 * z)) & 255;
                // Teint entièrement raccordé à celui de l'image (un reste de 25 % laissait voir le disque)
                double v = (P[i * 3 + z] - mp[z]) * g[z] + mt[z];
                out = (out << 8) | (int) Math.max(0, Math.min(255, Math.round(tv * (1 - k) + v * k)));
            }
            tp[o] = out;
        }
        return true;
    }
}
