package com.arweather.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Build;
import android.os.SystemClock;
import android.service.wallpaper.WallpaperService;
import android.content.SharedPreferences;
import android.view.SurfaceHolder;

import java.util.Calendar;
import java.util.Random;
import java.util.TimeZone;

public final class WeatherWallpaperService extends WallpaperService {
    public static final String PREFERENCES = "ar_weather_wallpaper";

    @Override
    public Engine onCreateEngine() {
        return new SceneEngine();
    }

    private final class SceneEngine extends Engine implements Runnable {
        private static final long FAST_FRAME_MS = 16L;
        private static final long MEDIUM_FRAME_MS = 20L;
        private static final long SAFE_FRAME_MS = 33L;
        private static final int STAR_COUNT = 110;
        private final float[] BACK_RIDGE = {
                0f, .62f, .13f, .48f, .27f, .60f, .43f, .42f,
                .59f, .61f, .76f, .46f, .90f, .59f, 1f, .53f
        };
        private final float[] MAIN_RIDGE = {
                0f, .70f, .12f, .59f, .24f, .45f, .34f, .63f,
                .52f, .43f, .70f, .65f, .84f, .50f, 1f, .67f
        };
        private final float[] FRONT_RIDGE = {
                0f, .78f, .18f, .68f, .33f, .75f, .51f, .61f,
                .69f, .74f, .86f, .62f, 1f, .76f
        };

        private final HandlerThread renderThread = new HandlerThread("ARWeatherWallpaper");
        private final Handler handler;
        private final WeatherGlScene glScene = new WeatherGlScene();
        private final Paint wallpaperPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
        private final Rect wallpaperSource = new Rect();
        private final RectF wallpaperDestination = new RectF();
        private Bitmap wallpaperBitmap;
        private boolean wallpaperLoadAttempted;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path ridgePath = new Path();
        private final float[] starX = new float[STAR_COUNT];
        private final float[] starY = new float[STAR_COUNT];
        private final float[] starSize = new float[STAR_COUNT];
        private final float[] starPhase = new float[STAR_COUNT];
        private volatile boolean visible;
        private volatile boolean destroyed;
        private double latitude;
        private double longitude;
        private double solarAltitude;
        private TimeZone sceneTimeZone = TimeZone.getDefault();
        private int sceneIndex = -1;
        private int previousSceneIndex = -1;
        private long sceneTransitionStarted;
        private static final long SCENE_CROSSFADE_MS = 10000L;
        private double hourAngle;
        private long lastPreferenceRead;
        private long lastSolarUpdate;
        private long lastShaderUpdate;
        private int shaderWidth;
        private int shaderHeight;
        private Shader skyShader;
        private Shader waterShader;
        private Shader twilightShader;
        private Shader sunGlowShader;
        private Shader sunDiskShader;
        private Shader moonGlowShader;
        private Shader moonDiskShader;
        private Shader waterGlowShader;
        private long frameDelayMs = FAST_FRAME_MS;
        private int slowFrameCount;
        private int fastFrameCount;
        private volatile float pageOffset = .5f;
        private volatile int surfaceWidth;
        private volatile int surfaceHeight;

        SceneEngine() {
            renderThread.start();
            handler = new Handler(renderThread.getLooper());
            Random random = new Random(1796319714334L);
            for (int i = 0; i < STAR_COUNT; i++) {
                starX[i] = random.nextFloat();
                starY[i] = random.nextFloat() * .63f;
                starSize[i] = .55f + random.nextFloat() * 1.45f;
                starPhase[i] = random.nextFloat() * (float) (Math.PI * 2.0);
            }
            setTouchEventsEnabled(false);
        }

        @Override
        public void onVisibilityChanged(boolean isVisible) {
            super.onVisibilityChanged(isVisible);
            visible = isVisible;
            handler.removeCallbacks(this);
            if (visible) handler.post(this);
        }

        @Override
        public void onSurfaceChanged(SurfaceHolder holder, int format, int width, int height) {
            super.onSurfaceChanged(holder, format, width, height);
            surfaceWidth = width;
            surfaceHeight = height;
            glScene.markSurfaceChanged();
            if (visible) handler.post(this);
        }

        @Override
        public void onSurfaceDestroyed(SurfaceHolder holder) {
            handler.removeCallbacks(this);
            handler.post(glScene::releaseSurface);
            super.onSurfaceDestroyed(holder);
        }

        @Override
        public void onOffsetsChanged(float xOffset, float yOffset, float xOffsetStep,
                                     float yOffsetStep, int xPixelOffset, int yPixelOffset) {
            super.onOffsetsChanged(xOffset, yOffset, xOffsetStep, yOffsetStep, xPixelOffset, yPixelOffset);
            pageOffset = xOffset;
            if (visible) handler.post(this);
        }

        @Override
        public void onDestroy() {
            destroyed = true;
            visible = false;
            handler.removeCallbacks(this);
            handler.post(() -> {
                glScene.release();
                if (wallpaperBitmap != null && !wallpaperBitmap.isRecycled()) wallpaperBitmap.recycle();
                wallpaperBitmap = null;
                renderThread.quitSafely();
            });
            super.onDestroy();
        }

        @Override
        public void run() {
            renderFrame();
        }

        private void renderFrame() {
            handler.removeCallbacks(this);
            if (!visible || destroyed) return;
            SurfaceHolder holder = getSurfaceHolder();
            Canvas canvas = null;
            long frameStarted = SystemClock.uptimeMillis();
            try {
                long now = System.currentTimeMillis();
                refreshLocation(now);
                if (now - lastSolarUpdate >= 1000L) {
                    updateSolarPosition(now);
                    updateSceneIndex(now);
                    lastSolarUpdate = now;
                }

                int width = surfaceWidth;
                int height = surfaceHeight;
                boolean gpuDrawn = false;
                Bitmap wallpaper = loadWallpaperBitmap();
                if (width > 0 && height > 0) {
                    float horizon = height * .685f;
                    float driftX = (pageOffset - .5f) * width * .045f;
                    float sunX = width * (.5f + .465f * (float) Math.sin(hourAngle)) - driftX;
                    float sunY = horizon - (float) solarAltitude * height * .0074f;
                    float moonX = width * (.5f - .43f * (float) Math.sin(hourAngle)) - driftX;
                    float moonElevation = clamp((float) (-solarAltitude * .72 + 8.0), 8f, 72f);
                    float moonY = horizon - moonElevation * height * .0065f;
                    int currentScene = sceneIndex < 0 ? 3 : sceneIndex;
                    int fromScene = previousSceneIndex >= 0 ? previousSceneIndex : currentScene;
                    float sceneMix = previousSceneIndex >= 0
                            ? smoothstep(0f, (float) SCENE_CROSSFADE_MS,
                                    now - sceneTransitionStarted) : 1f;
                    gpuDrawn = glScene.draw(holder.getSurface(), width, height, now,
                            SystemClock.uptimeMillis(), sunX / width, 1f - sunY / height,
                            moonX / width, 1f - moonY / height,
                            (float) solarAltitude, currentScene, fromScene, sceneMix, pageOffset, wallpaper);
                }

                if (!gpuDrawn) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        try {
                            canvas = holder.lockHardwareCanvas();
                        } catch (RuntimeException unavailable) {
                            canvas = holder.lockCanvas();
                        }
                    } else {
                        canvas = holder.lockCanvas();
                    }
                    if (canvas != null) {
                        if (wallpaper != null) drawWallpaperFallback(canvas, now, wallpaper);
                        else drawLandscape(canvas, now);
                    }
                }
            } catch (RuntimeException ignored) {
                // The home screen may briefly recreate its wallpaper surface during rotation.
            } finally {
                if (canvas != null) {
                    try {
                        holder.unlockCanvasAndPost(canvas);
                    } catch (RuntimeException ignored) {
                        // A detached surface will be redrawn when Android reports it again.
                    }
                }
            }
            long frameTime = SystemClock.uptimeMillis() - frameStarted;
            adaptFrameRate(frameTime);
            if (visible && !destroyed) {
                handler.postDelayed(this, Math.max(0L, frameDelayMs - frameTime));
            }
        }

        private void adaptFrameRate(long frameTimeMs) {
            long slowThreshold = frameDelayMs == FAST_FRAME_MS ? 22L
                    : frameDelayMs == MEDIUM_FRAME_MS ? 29L : 36L;
            if (frameTimeMs >= slowThreshold) {
                slowFrameCount++;
                fastFrameCount = 0;
                if (slowFrameCount >= 10) {
                    frameDelayMs = frameDelayMs == FAST_FRAME_MS ? MEDIUM_FRAME_MS : SAFE_FRAME_MS;
                    slowFrameCount = 0;
                }
            } else {
                slowFrameCount = Math.max(0, slowFrameCount - 1);
                if (frameTimeMs <= 12L) {
                    fastFrameCount++;
                    if (frameDelayMs != FAST_FRAME_MS && fastFrameCount >= 90) {
                        frameDelayMs = FAST_FRAME_MS;
                        fastFrameCount = 0;
                    }
                } else {
                    fastFrameCount = 0;
                }
            }
        }

        private void refreshLocation(long now) {
            if (now - lastPreferenceRead < 5000L) return;
            lastPreferenceRead = now;
            SharedPreferences preferences = WeatherWallpaperService.this.getSharedPreferences(PREFERENCES, MODE_PRIVATE);
            String timezoneId = preferences.getString("timezone", "");
            if (!timezoneId.isEmpty()) {
                TimeZone candidate = TimeZone.getTimeZone(timezoneId);
                if ("GMT".equals(timezoneId) || !"GMT".equals(candidate.getID())) {
                    sceneTimeZone = candidate;
                }
            }
            try {
                double nextLatitude = Double.parseDouble(preferences.getString("latitude", ""));
                double nextLongitude = Double.parseDouble(preferences.getString("longitude", ""));
                if (nextLatitude >= -90 && nextLatitude <= 90
                        && nextLongitude >= -180 && nextLongitude <= 180) {
                    latitude = nextLatitude;
                    longitude = nextLongitude;
                }
            } catch (NumberFormatException ignored) {
            }
        }

        private void updateSolarPosition(long now) {
            // Approximate apparent solar position from UTC time and the selected location.
            double julianDay = now / 86400000.0 + 2440587.5;
            double days = julianDay - 2451545.0;
            double meanLongitude = normalizeDegrees(280.460 + .9856474 * days);
            double meanAnomaly = Math.toRadians(normalizeDegrees(357.528 + .9856003 * days));
            double eclipticLongitude = Math.toRadians(meanLongitude
                    + 1.915 * Math.sin(meanAnomaly) + .020 * Math.sin(2.0 * meanAnomaly));
            double obliquity = Math.toRadians(23.439 - .0000004 * days);
            double rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude),
                    Math.cos(eclipticLongitude));
            double declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
            double siderealDegrees = normalizeDegrees(280.46061837 + 360.98564736629 * days);
            hourAngle = normalizeRadians(Math.toRadians(siderealDegrees + longitude) - rightAscension);
            double latitudeRadians = Math.toRadians(latitude);
            solarAltitude = Math.asin(
                    Math.sin(latitudeRadians) * Math.sin(declination)
                            + Math.cos(latitudeRadians) * Math.cos(declination) * Math.cos(hourAngle));
            solarAltitude = Math.toDegrees(solarAltitude);
        }

        private void updateSceneIndex(long now) {
            Calendar localTime = Calendar.getInstance(sceneTimeZone);
            localTime.setTimeInMillis(now);
            int hour = localTime.get(Calendar.HOUR_OF_DAY);
            int nextScene = hour >= 6 && hour < 10 ? 0
                    : hour >= 10 && hour < 16 ? 1
                    : hour >= 16 && hour < 19 ? 2 : 3;
            if (nextScene != sceneIndex) {
                previousSceneIndex = sceneIndex;
                sceneIndex = nextScene;
                sceneTransitionStarted = now;
            }
        }

        private Bitmap loadWallpaperBitmap() {
            if (wallpaperBitmap != null || wallpaperLoadAttempted) return wallpaperBitmap;
            wallpaperLoadAttempted = true;
            try {
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inScaled = false;
                options.inPreferredConfig = Bitmap.Config.ARGB_8888;
                wallpaperBitmap = BitmapFactory.decodeResource(
                        WeatherWallpaperService.this.getResources(), R.drawable.wallpaper, options);
            } catch (RuntimeException ignored) {
                wallpaperBitmap = null;
            }
            return wallpaperBitmap;
        }

        private void drawWallpaperFallback(Canvas canvas, long now, Bitmap wallpaper) {
            float width = canvas.getWidth();
            float height = canvas.getHeight();
            if (width <= 0f || height <= 0f) return;
            int currentScene = sceneIndex < 0 ? 3 : sceneIndex;
            int fromScene = previousSceneIndex >= 0 ? previousSceneIndex : currentScene;
            float sceneMix = previousSceneIndex >= 0
                    ? smoothstep(0f, (float) SCENE_CROSSFADE_MS, now - sceneTransitionStarted) : 1f;
            if (fromScene != currentScene && sceneMix < 1f) {
                drawWallpaperPanel(canvas, wallpaper, fromScene, 1f - sceneMix, width, height, now);
                drawWallpaperPanel(canvas, wallpaper, currentScene, sceneMix, width, height, now);
            } else {
                drawWallpaperPanel(canvas, wallpaper, currentScene, 1f, width, height, now);
            }
            drawWallpaperWaterShimmer(canvas, width, height, now, currentScene);
        }

        private void drawWallpaperPanel(Canvas canvas, Bitmap wallpaper, int scene, float alpha,
                                        float width, float height, long now) {
            int panelLeft = scene * wallpaper.getWidth() / 4;
            int panelRight = (scene + 1) * wallpaper.getWidth() / 4;
            float panelWidth = panelRight - panelLeft;
            float panelHeight = wallpaper.getHeight();
            if (panelWidth <= 0f || panelHeight <= 0f) return;
            float targetAspect = width / height;
            float cropWidth = panelWidth;
            float cropHeight = panelHeight;
            if (panelWidth / panelHeight > targetAspect) cropWidth = panelHeight * targetAspect;
            else cropHeight = panelWidth / targetAspect;
            cropWidth /= 1.035f;
            cropHeight /= 1.035f;
            float spareX = Math.max(0f, panelWidth - cropWidth);
            float spareY = Math.max(0f, panelHeight - cropHeight);
            float panX = spareX * (.5f + (pageOffset - .5f) * .34f
                    + .12f * (float) Math.sin(now * .000055f));
            float panY = spareY * (.5f + .14f * (float) Math.cos(now * .000043f));
            int left = panelLeft + Math.round(clamp(panX, 0f, spareX));
            int top = Math.round(clamp(panY, 0f, spareY));
            int right = Math.min(panelRight, left + Math.max(1, Math.round(cropWidth)));
            int bottom = Math.min(wallpaper.getHeight(), top + Math.max(1, Math.round(cropHeight)));
            wallpaperSource.set(left, top, right, bottom);
            float overscanX = width * .012f;
            float overscanY = height * .012f;
            wallpaperDestination.set(-overscanX, -overscanY, width + overscanX, height + overscanY);
            wallpaperPaint.setAlpha(Math.round(clamp(alpha, 0f, 1f) * 255f));
            canvas.drawBitmap(wallpaper, wallpaperSource, wallpaperDestination, wallpaperPaint);
            wallpaperPaint.setAlpha(255);
        }

        private void drawWallpaperWaterShimmer(Canvas canvas, float width, float height,
                                               long now, int scene) {
            float intensity = scene == 3 ? .55f : scene == 2 ? .8f : .5f;
            paint.setShader(null);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            for (int i = 0; i < 12; i++) {
                float phase = now * .001f + i * 1.73f;
                float y = height * (.805f + i * .014f);
                float center = width * (.5f + .17f * (float) Math.sin(i * 2.1f + now * .00018f));
                float length = width * (.018f + .015f * (.5f + .5f * (float) Math.sin(phase)));
                int alpha = (int) ((4f + 9f * (.5f + .5f * (float) Math.sin(phase))) * intensity);
                paint.setColor(Color.argb(alpha, scene == 3 ? 201 : 255, scene == 3 ? 218 : 225, 218));
                paint.setStrokeWidth(Math.max(1f, height * .0008f));
                canvas.drawLine(center - length, y, center + length, y, paint);
            }
            paint.setStyle(Paint.Style.FILL);
        }

        private void drawLandscape(Canvas canvas, long now) {
            float width = canvas.getWidth();
            float height = canvas.getHeight();
            if (width <= 0 || height <= 0) return;
            float altitude = (float) solarAltitude;
            float daylight = smoothstep(-8f, 7f, altitude);
            float night = 1f - daylight;
            float horizon = height * .685f;
            float driftX = (pageOffset - .5f) * width * .045f;
            float sunX = width * (.5f + .465f * (float) Math.sin(hourAngle)) - driftX;
            float sunY = horizon - altitude * height * .0074f;
            float moonX = width * (.5f - .43f * (float) Math.sin(hourAngle)) - driftX;
            float moonElevation = clamp(-altitude * .72f + 8f, 8f, 72f);
            float moonY = horizon - moonElevation * height * .0065f;

            int currentScene = sceneIndex < 0 ? 3 : sceneIndex;
            int fromScene = previousSceneIndex >= 0 ? previousSceneIndex : currentScene;
            float sceneMix = previousSceneIndex >= 0
                    ? smoothstep(0f, (float) SCENE_CROSSFADE_MS, now - sceneTransitionStarted) : 1f;
            if (now - lastShaderUpdate >= 500L || width != shaderWidth || height != shaderHeight) {
                prepareShaders(width, height, daylight, night, altitude,
                        horizon, sunX, sunY, moonX, moonY, fromScene, currentScene, sceneMix);
                lastShaderUpdate = now;
                shaderWidth = (int) width;
                shaderHeight = (int) height;
            }

            paint.setStyle(Paint.Style.FILL);
            paint.setShader(skyShader);
            canvas.drawRect(0f, 0f, width, height, paint);
            paint.setShader(null);

            drawTwilight(canvas, width, height, sunX, horizon, altitude);
            drawStars(canvas, width, height, now, night);
            if (altitude > -7f) drawSun(canvas, sunX, sunY, width, height, altitude, now);
            if (altitude < -2f) drawMoon(canvas, moonX, moonY, width, height, night);
            drawClouds(canvas, width, height, now, daylight, night, driftX);
            drawMountains(canvas, width, height, daylight, night, sunX, driftX);
            drawLake(canvas, width, height, sunX, moonX, daylight, night, now);
            drawForeground(canvas, width, height, daylight, night, driftX);
        }

        private void prepareShaders(float width, float height, float daylight, float night,
                                    float altitude, float horizon, float sunX, float sunY,
                                    float moonX, float moonY, int fromScene, int toScene,
                                    float sceneMix) {
            int top = blendColor(sceneColor(fromScene, 0), sceneColor(toScene, 0), sceneMix);
            int middle = blendColor(sceneColor(fromScene, 1), sceneColor(toScene, 1), sceneMix);
            int lowerSky = blendColor(sceneColor(fromScene, 2), sceneColor(toScene, 2), sceneMix);
            int distant = blendColor(sceneColor(fromScene, 3), sceneColor(toScene, 3), sceneMix);
            skyShader = new LinearGradient(0f, 0f, 0f, height,
                    new int[] { top, middle, lowerSky, distant },
                    new float[] { 0f, .48f, .72f, 1f }, Shader.TileMode.CLAMP);

            int waterTop = blendColor(Color.rgb(38, 59, 82), Color.rgb(161, 187, 184), daylight);
            int waterBottom = blendColor(Color.rgb(12, 27, 47), Color.rgb(36, 83, 91), daylight);
            waterShader = new LinearGradient(0f, height * .69f, 0f, height,
                    waterTop, waterBottom, Shader.TileMode.CLAMP);
            float glow = 1f - smoothstep(1f, 19f, Math.abs(altitude));
            twilightShader = glow <= .01f ? null : new RadialGradient(sunX, horizon,
                    Math.max(width, height) * .55f, Color.argb((int) (105f * glow), 255, 164, 126),
                    Color.TRANSPARENT, Shader.TileMode.CLAMP);

            float radius = Math.min(width, height) * .045f;
            float sunVisibility = 1f - smoothstep(1f, 8f, -altitude);
            int sunGlow = Color.argb((int) (70f * sunVisibility), 255, 198, 134);
            sunGlowShader = new RadialGradient(sunX, sunY, radius * 4.2f,
                    new int[] { sunGlow, Color.argb(20, 255, 202, 144), Color.TRANSPARENT },
                    new float[] { 0f, .36f, 1f }, Shader.TileMode.CLAMP);
            sunDiskShader = new RadialGradient(sunX - radius * .28f, sunY - radius * .34f,
                    radius,
                    new int[] { Color.rgb(255, 249, 231), Color.rgb(255, 231, 184), Color.rgb(246, 189, 132) },
                    new float[] { 0f, .48f, 1f }, Shader.TileMode.CLAMP);

            float moonRadius = Math.min(width, height) * .028f;
            moonGlowShader = new RadialGradient(moonX, moonY, moonRadius * 3.2f,
                    new int[] { Color.argb((int) (62f * night), 179, 211, 255), Color.TRANSPARENT },
                    new float[] { 0f, 1f }, Shader.TileMode.CLAMP);
            moonDiskShader = new RadialGradient(moonX - moonRadius * .27f, moonY - moonRadius * .31f,
                    moonRadius, new int[] { Color.rgb(249, 250, 255), Color.rgb(202, 216, 241), Color.rgb(111, 128, 164) },
                    new float[] { 0f, .58f, 1f }, Shader.TileMode.CLAMP);
            float reflectionX = daylight > .34f ? sunX : moonX;
            float reflection = Math.max(.13f, daylight * .46f + night * .18f);
            waterGlowShader = new RadialGradient(reflectionX, height * .73f,
                    width * .34f, Color.argb((int) (55f * reflection), 250, 216, 169),
                    Color.TRANSPARENT, Shader.TileMode.CLAMP);
        }

        private int sceneColor(int scene, int band) {
            if (scene == 0) {
                switch (band) {
                    case 0: return Color.rgb(66, 87, 119);
                    case 1: return Color.rgb(133, 126, 154);
                    case 2: return Color.rgb(207, 148, 128);
                    default: return Color.rgb(239, 194, 157);
                }
            }
            if (scene == 1) {
                switch (band) {
                    case 0: return Color.rgb(51, 105, 151);
                    case 1: return Color.rgb(109, 158, 192);
                    case 2: return Color.rgb(187, 197, 190);
                    default: return Color.rgb(223, 215, 190);
                }
            }
            if (scene == 2) {
                switch (band) {
                    case 0: return Color.rgb(48, 55, 82);
                    case 1: return Color.rgb(123, 83, 101);
                    case 2: return Color.rgb(211, 119, 91);
                    default: return Color.rgb(244, 174, 116);
                }
            }
            switch (band) {
                case 0: return Color.rgb(7, 15, 31);
                case 1: return Color.rgb(21, 32, 53);
                case 2: return Color.rgb(49, 55, 76);
                default: return Color.rgb(78, 76, 91);
            }
        }

        private void drawTwilight(Canvas canvas, float width, float height, float sunX,
                                  float horizon, float altitude) {
            if (twilightShader == null) return;
            paint.setShader(twilightShader);
            canvas.drawRect(0f, 0f, width, height, paint);
            paint.setShader(null);
        }

        private void drawStars(Canvas canvas, float width, float height, long now, float night) {
            if (night < .02f) return;
            paint.setShader(null);
            for (int i = 0; i < STAR_COUNT; i++) {
                float twinkle = .56f + .44f * (float) Math.sin(now * .0012f + starPhase[i]);
                int alpha = (int) (205f * night * twinkle);
                paint.setColor(Color.argb(alpha, 223, 238, 255));
                canvas.drawCircle(starX[i] * width, starY[i] * height, starSize[i], paint);
            }
        }

        private void drawSun(Canvas canvas, float x, float y, float width, float height,
                             float altitude, long now) {
            float radius = Math.min(width, height) * .045f;
            float visibility = 1f - smoothstep(1f, 8f, -altitude);
            paint.setShader(sunGlowShader);
            canvas.drawCircle(x, y, radius * 4.2f, paint);
            paint.setShader(null);
            paint.setStrokeWidth(Math.max(1f, radius * .035f));
            for (int i = 0; i < 12; i++) {
                float angle = i * (float) (Math.PI / 6.0) + now * .000025f;
                float pulse = .5f + .5f * (float) Math.sin(now * .0007f + i * 1.8f);
                float inner = radius * 1.22f;
                float outer = radius * (1.62f + pulse * .18f);
                paint.setColor(Color.argb((int) ((10f + pulse * 22f) * visibility), 255, 226, 184));
                canvas.drawLine(x + (float) Math.cos(angle) * inner,
                        y + (float) Math.sin(angle) * inner,
                        x + (float) Math.cos(angle) * outer,
                        y + (float) Math.sin(angle) * outer, paint);
            }
            paint.setColor(Color.argb((int) (245f * visibility), 255, 221, 166));
            canvas.drawCircle(x, y, radius, paint);
            paint.setShader(sunDiskShader);
            canvas.drawCircle(x, y, radius * .68f, paint);
            paint.setShader(null);
        }

        private void drawMoon(Canvas canvas, float x, float y, float width, float height, float night) {
            float radius = Math.min(width, height) * .028f;
            paint.setShader(moonGlowShader);
            canvas.drawCircle(x, y, radius * 3.2f, paint);
            paint.setShader(null);
            paint.setShader(moonDiskShader);
            paint.setAlpha((int) (245f * night));
            canvas.drawCircle(x, y, radius, paint);
            paint.setShader(null);
            paint.setAlpha(255);
            paint.setColor(Color.argb((int) (68f * night), 112, 128, 159));
            canvas.drawCircle(x - radius * .30f, y - radius * .24f, radius * .13f, paint);
            canvas.drawCircle(x + radius * .28f, y + radius * .22f, radius * .10f, paint);
        }

        private void drawClouds(Canvas canvas, float width, float height, long now,
                                float daylight, float night, float driftX) {
            float scale = Math.min(width, height);
            float drift = (now % 180000L) / 180000f * width * .72f;
            int cloudDay = blendColor(Color.rgb(99, 121, 151), Color.rgb(246, 249, 247), daylight);
            int cloudColor = blendColor(cloudDay, Color.rgb(112, 133, 160), night * .72f);
            float[] positions = { .04f, .28f, .55f, .80f, .94f };
            float[] levels = { .20f, .30f, .13f, .26f, .39f };
            float[] sizes = { .13f, .095f, .11f, .16f, .085f };
            for (int i = 0; i < positions.length; i++) {
                float direction = i % 2 == 0 ? 1f : -.66f;
                float cloudWidth = scale * sizes[i] * 2.1f;
                float travel = (positions[i] * width + direction * drift - driftX) % (width + cloudWidth);
                if (travel < -cloudWidth) travel += width + cloudWidth;
                if (travel > width) travel -= width + cloudWidth;
                float x = travel;
                float y = height * levels[i];
                float puff = scale * sizes[i];
                int alpha = (int) ((35f + (i % 3) * 10f) * (.58f + daylight * .42f));
                drawCloud(canvas, x, y, puff, cloudColor, alpha);
            }
        }

        private void drawCloud(Canvas canvas, float x, float y, float size, int color, int alpha) {
            paint.setShader(null);
            int shadow = blendColor(color, Color.rgb(33, 47, 67), .48f);
            int highlight = blendColor(color, Color.rgb(255, 250, 239), .46f);
            paint.setColor(Color.argb((int) (alpha * .82f), Color.red(shadow), Color.green(shadow), Color.blue(shadow)));
            canvas.drawOval(x + size * .03f, y + size * .39f, x + size * 2.18f, y + size * .91f, paint);
            paint.setColor(Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color)));
            canvas.drawOval(x, y + size * .24f, x + size * 2.15f, y + size * .84f, paint);
            canvas.drawCircle(x + size * .54f, y + size * .38f, size * .43f, paint);
            canvas.drawCircle(x + size * 1.02f, y + size * .20f, size * .58f, paint);
            canvas.drawCircle(x + size * 1.55f, y + size * .40f, size * .40f, paint);
            paint.setColor(Color.argb((int) (alpha * .62f), Color.red(highlight), Color.green(highlight), Color.blue(highlight)));
            canvas.drawOval(x + size * .37f, y + size * .10f, x + size * 1.54f, y + size * .29f, paint);
        }

        private void drawMountains(Canvas canvas, float width, float height, float daylight,
                                  float night, float sunX, float driftX) {
            int back = blendColor(Color.rgb(38, 57, 83), Color.rgb(111, 140, 151), daylight);
            int main = blendColor(Color.rgb(29, 46, 70), Color.rgb(74, 104, 104), daylight);
            int front = blendColor(Color.rgb(22, 39, 56), Color.rgb(47, 80, 73), daylight);
            back = blendColor(back, Color.rgb(27, 38, 62), night * .28f);
            main = blendColor(main, Color.rgb(17, 31, 48), night * .25f);
            canvas.save();
            canvas.translate(-driftX * .32f, 0f);
            drawRidge(canvas, width, height, BACK_RIDGE, back);
            canvas.restore();

            canvas.save();
            canvas.translate(-driftX * .68f, 0f);
            drawRidge(canvas, width, height, MAIN_RIDGE, main);
            drawMountainFacets(canvas, width, height, daylight, night, sunX + driftX * .68f);
            drawSnowcap(canvas, width, height, .24f, .45f, .34f, daylight);
            drawSnowcap(canvas, width, height, .52f, .43f, .62f, daylight);
            drawSnowcap(canvas, width, height, .84f, .50f, .94f, daylight);
            canvas.restore();

            canvas.save();
            canvas.translate(-driftX, 0f);
            drawRidge(canvas, width, height, FRONT_RIDGE, front);
            canvas.restore();
        }

        private void drawMountainFacets(Canvas canvas, float width, float height,
                                        float daylight, float night, float sunX) {
            int light = blendColor(Color.rgb(92, 111, 139), Color.rgb(168, 187, 190), daylight);
            int shade = blendColor(Color.rgb(22, 35, 58), Color.rgb(59, 80, 91), daylight);
            shade = blendColor(shade, Color.rgb(11, 21, 39), night * .34f);
            drawPeakFaces(canvas, width, height, .24f, .45f, .12f, .59f, .34f, .63f,
                    .285f, .585f, sunX, light, shade);
            drawPeakFaces(canvas, width, height, .52f, .43f, .34f, .63f, .70f, .65f,
                    .605f, .585f, sunX, light, shade);
            drawPeakFaces(canvas, width, height, .84f, .50f, .70f, .65f, 1f, .67f,
                    .91f, .60f, sunX, light, shade);
        }

        private void drawPeakFaces(Canvas canvas, float width, float height,
                                   float peakX, float peakY, float leftX, float leftY,
                                   float rightX, float rightY, float splitX, float splitY,
                                   float sunX, int light, int shade) {
            int leftColor = sunX < peakX * width ? light : shade;
            int rightColor = sunX < peakX * width ? shade : light;
            ridgePath.reset();
            ridgePath.moveTo(leftX * width, leftY * height);
            ridgePath.lineTo(peakX * width, peakY * height);
            ridgePath.lineTo(splitX * width, splitY * height);
            ridgePath.close();
            paint.setShader(null);
            paint.setColor(leftColor);
            canvas.drawPath(ridgePath, paint);
            ridgePath.reset();
            ridgePath.moveTo(peakX * width, peakY * height);
            ridgePath.lineTo(rightX * width, rightY * height);
            ridgePath.lineTo(splitX * width, splitY * height);
            ridgePath.close();
            paint.setColor(rightColor);
            canvas.drawPath(ridgePath, paint);
        }

        private void drawRidge(Canvas canvas, float width, float height, float[] points, int color) {
            ridgePath.reset();
            ridgePath.moveTo(0f, height * .82f);
            for (int i = 0; i < points.length; i += 2) {
                ridgePath.lineTo(points[i] * width, points[i + 1] * height);
            }
            ridgePath.lineTo(width, height * .82f);
            ridgePath.close();
            paint.setShader(null);
            paint.setColor(color);
            canvas.drawPath(ridgePath, paint);
        }

        private void drawSnowcap(Canvas canvas, float width, float height,
                                float left, float peak, float right, float daylight) {
            int alpha = (int) (105f + daylight * 105f);
            paint.setColor(Color.argb(alpha, 220, 232, 233));
            ridgePath.reset();
            ridgePath.moveTo(width * left, height * .55f);
            ridgePath.lineTo(width * peak, height * (peak < .30f ? .45f : .43f));
            ridgePath.lineTo(width * right, height * .57f);
            ridgePath.lineTo(width * (peak + (right - peak) * .17f), height * .54f);
            ridgePath.lineTo(width * peak, height * (peak < .30f ? .49f : .48f));
            ridgePath.lineTo(width * (left + (peak - left) * .45f), height * .56f);
            ridgePath.close();
            canvas.drawPath(ridgePath, paint);
        }

        private void drawLake(Canvas canvas, float width, float height,
                              float sunX, float moonX, float daylight, float night, long now) {
            float lakeTop = height * .69f;
            paint.setShader(waterShader);
            canvas.drawRect(0f, lakeTop, width, height, paint);
            paint.setShader(null);

            float reflectionX = daylight > .34f ? sunX : moonX;
            float reflection = Math.max(.13f, daylight * .46f + night * .18f);
            paint.setShader(waterGlowShader);
            canvas.drawRect(0f, lakeTop, width, height * .92f, paint);
            paint.setShader(null);

            for (int i = 0; i < 22; i++) {
                float band = (i + 1f) / 23f;
                float y = lakeTop + band * height * .25f;
                float shimmer = .5f + .5f * (float) Math.sin(now * .0011f + i * 1.73f);
                float lineWidth = width * (.018f + (i % 6) * .009f) * (.7f + shimmer * .3f);
                float center = reflectionX + (float) Math.sin(i * 2.13f + now * .00025f) * width * .045f;
                paint.setColor(Color.argb((int) ((10f + 25f * shimmer) * reflection),
                        224, 237, 226));
                paint.setStrokeWidth(Math.max(1f, height * .0007f));
                canvas.drawLine(center - lineWidth, y, center + lineWidth, y, paint);
            }
        }

        private void drawForeground(Canvas canvas, float width, float height, float daylight,
                                   float night, float driftX) {
            int bank = blendColor(Color.rgb(12, 29, 37), Color.rgb(37, 76, 57), daylight);
            paint.setColor(blendColor(bank, Color.rgb(10, 22, 33), night * .25f));
            ridgePath.reset();
            ridgePath.moveTo(0f, height * .88f);
            ridgePath.lineTo(width * .16f, height * .83f);
            ridgePath.lineTo(width * .31f, height * .87f);
            ridgePath.lineTo(width * .49f, height * .82f);
            ridgePath.lineTo(width * .68f, height * .88f);
            ridgePath.lineTo(width * .83f, height * .84f);
            ridgePath.lineTo(width, height * .88f);
            ridgePath.lineTo(width, height);
            ridgePath.lineTo(0f, height);
            ridgePath.close();
            canvas.drawPath(ridgePath, paint);

            int pine = blendColor(Color.rgb(9, 24, 35), Color.rgb(20, 51, 42), daylight);
            float[] treePositions = { .015f, .08f, .15f, .88f, .95f, .995f };
            float[] treeSizes = { .070f, .045f, .058f, .052f, .074f, .048f };
            for (int i = 0; i < treePositions.length; i++) {
                float x = treePositions[i] * width - driftX * (i % 2 == 0 ? .15f : -.15f);
                float size = height * treeSizes[i];
                drawPine(canvas, x, height * (.925f + (i % 2) * .012f), size, pine);
            }

            int foreground = blendColor(Color.rgb(8, 22, 29), Color.rgb(24, 55, 38), daylight);
            paint.setColor(foreground);
            canvas.drawRect(0f, height * .965f, width, height, paint);
        }

        private void drawPine(Canvas canvas, float x, float baseY, float size, int color) {
            paint.setColor(color);
            for (int tier = 0; tier < 3; tier++) {
                float top = baseY - size * (1f - tier * .25f);
                float half = size * (.22f + tier * .035f);
                ridgePath.reset();
                ridgePath.moveTo(x, top);
                ridgePath.lineTo(x - half, baseY - size * (tier * .22f));
                ridgePath.lineTo(x + half, baseY - size * (tier * .22f));
                ridgePath.close();
                canvas.drawPath(ridgePath, paint);
            }
            canvas.drawRect(x - size * .035f, baseY - size * .20f, x + size * .035f, baseY, paint);
        }

        private float smoothstep(float edge0, float edge1, float value) {
            float t = clamp((value - edge0) / (edge1 - edge0), 0f, 1f);
            return t * t * (3f - 2f * t);
        }

        private float clamp(float value, float min, float max) {
            return Math.max(min, Math.min(max, value));
        }

        private int blendColor(int from, int to, float amount) {
            float t = clamp(amount, 0f, 1f);
            return Color.rgb(
                    Math.round(Color.red(from) + (Color.red(to) - Color.red(from)) * t),
                    Math.round(Color.green(from) + (Color.green(to) - Color.green(from)) * t),
                    Math.round(Color.blue(from) + (Color.blue(to) - Color.blue(from)) * t));
        }

        private double normalizeDegrees(double value) {
            value %= 360.0;
            return value < 0.0 ? value + 360.0 : value;
        }

        private double normalizeRadians(double value) {
            while (value > Math.PI) value -= Math.PI * 2.0;
            while (value < -Math.PI) value += Math.PI * 2.0;
            return value;
        }
    }
}
