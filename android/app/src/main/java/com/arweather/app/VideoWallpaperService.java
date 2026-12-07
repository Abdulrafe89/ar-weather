package com.arweather.app;

import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.service.wallpaper.WallpaperService;
import android.view.SurfaceHolder;

import java.io.IOException;
import java.util.Calendar;
import java.util.TimeZone;

/**
 * Native Android live wallpaper backed by the exact supplied Swiss Alps MP4.
 * The current city timezone and solar times are written by MainActivity's JS bridge.
 */
public final class VideoWallpaperService extends WallpaperService {
    private static final String VIDEO_ASSET = "assets/videos/swiss-alps-day-night.mp4";
    private static final long SYNC_INTERVAL_MS = 30_000L;

    @Override
    public Engine onCreateEngine() {
        return new VideoEngine();
    }

    private final class VideoEngine extends Engine {
        private final Handler handler = new Handler(Looper.getMainLooper());
        private MediaPlayer player;
        private SurfaceHolder surfaceHolder;
        private boolean visible;
        private boolean prepared;
        private String timezone = TimeZone.getDefault().getID();
        private String sunrise = "";
        private String sunset = "";

        private final Runnable syncRunnable = new Runnable() {
            @Override
            public void run() {
                if (!visible) return;
                refreshPreferences();
                synchronizeVideo();
                handler.postDelayed(this, SYNC_INTERVAL_MS);
            }
        };

        @Override
        public void onVisibilityChanged(boolean visible) {
            this.visible = visible;
            if (visible) {
                refreshPreferences();
                synchronizeVideo();
                startVideo();
                handler.removeCallbacks(syncRunnable);
                handler.post(syncRunnable);
            } else {
                handler.removeCallbacks(syncRunnable);
                pauseVideo();
            }
        }

        @Override
        public void onSurfaceCreated(SurfaceHolder holder) {
            super.onSurfaceCreated(holder);
            surfaceHolder = holder;
            createPlayer();
        }

        @Override
        public void onSurfaceChanged(SurfaceHolder holder, int format, int width, int height) {
            super.onSurfaceChanged(holder, format, width, height);
            surfaceHolder = holder;
            if (player != null) player.setDisplay(holder);
        }

        @Override
        public void onSurfaceDestroyed(SurfaceHolder holder) {
            if (player != null) player.setDisplay(null);
            surfaceHolder = null;
            super.onSurfaceDestroyed(holder);
        }

        @Override
        public void onDestroy() {
            handler.removeCallbacksAndMessages(null);
            releasePlayer();
            super.onDestroy();
        }

        private void createPlayer() {
            releasePlayer();
            player = new MediaPlayer();
            player.setLooping(true);
            player.setVolume(0f, 0f);
            if (surfaceHolder != null) player.setDisplay(surfaceHolder);
            player.setOnPreparedListener(mediaPlayer -> {
                prepared = true;
                synchronizeVideo();
                startVideo();
            });
            player.setOnErrorListener((mediaPlayer, what, extra) -> {
                prepared = false;
                return true;
            });
            try {
                android.content.res.AssetFileDescriptor descriptor = getAssets().openFd(VIDEO_ASSET);
                player.setDataSource(descriptor.getFileDescriptor(), descriptor.getStartOffset(), descriptor.getLength());
                descriptor.close();
                player.prepareAsync();
            } catch (IOException | RuntimeException error) {
                prepared = false;
                releasePlayer();
            }
        }

        private void releasePlayer() {
            prepared = false;
            if (player != null) {
                try {
                    player.stop();
                } catch (IllegalStateException ignored) {
                }
                player.reset();
                player.release();
                player = null;
            }
        }

        private void startVideo() {
            if (visible && prepared && player != null) {
                try {
                    if (!player.isPlaying()) player.start();
                } catch (IllegalStateException ignored) {
                }
            }
        }

        private void pauseVideo() {
            if (player != null) {
                try {
                    if (player.isPlaying()) player.pause();
                } catch (IllegalStateException ignored) {
                }
            }
        }

        private void refreshPreferences() {
            android.content.SharedPreferences preferences =
                    getSharedPreferences(WeatherWallpaperService.PREFERENCES, MODE_PRIVATE);
            timezone = preferences.getString("timezone", TimeZone.getDefault().getID());
            sunrise = preferences.getString("sunrise", "");
            sunset = preferences.getString("sunset", "");
        }

        private void synchronizeVideo() {
            if (!prepared || player == null || player.getDuration() <= 0) return;
            int target = mapLocalTimeToVideoMillis();
            try {
                if (Math.abs(player.getCurrentPosition() - target) > 1_500) {
                    player.seekTo(target);
                }
            } catch (IllegalStateException ignored) {
            }
        }

        private int mapLocalTimeToVideoMillis() {
            Calendar now = Calendar.getInstance(TimeZone.getTimeZone(timezone));
            int current = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
            int sunriseMinute = parseMinute(sunrise, 6 * 60);
            int sunsetMinute = parseMinute(sunset, 18 * 60);
            int morning = Math.min(sunsetMinute - 60, sunriseMinute + 120);
            int afternoon = sunriseMinute + Math.round((sunsetMinute - sunriseMinute) * .58f);
            int golden = Math.max(morning, sunsetMinute - 120);
            int afterSunset = sunsetMinute + 120;
            float marker;
            if (current < sunriseMinute) marker = .96f;
            else if (current < morning) marker = lerp(current, sunriseMinute, morning, .12f, .27f);
            else if (current < afternoon) marker = lerp(current, morning, afternoon, .27f, .50f);
            else if (current < golden) marker = lerp(current, afternoon, golden, .50f, .70f);
            else if (current < sunsetMinute) marker = lerp(current, golden, sunsetMinute, .70f, .82f);
            else if (current < afterSunset) marker = lerp(current, sunsetMinute, afterSunset, .82f, .96f);
            else marker = .96f;
            return Math.max(0, Math.min(player.getDuration() - 50, Math.round(player.getDuration() * marker)));
        }

        private int parseMinute(String iso, int fallback) {
            if (iso == null) return fallback;
            int marker = iso.indexOf('T');
            if (marker < 0 || iso.length() < marker + 6) return fallback;
            try {
                int hour = Integer.parseInt(iso.substring(marker + 1, marker + 3));
                int minute = Integer.parseInt(iso.substring(marker + 4, marker + 6));
                return hour * 60 + minute;
            } catch (RuntimeException error) {
                return fallback;
            }
        }

        private float lerp(int value, int start, int end, float startPosition, float endPosition) {
            if (end <= start) return endPosition;
            float progress = (value - start) / (float) (end - start);
            return startPosition + Math.max(0f, Math.min(1f, progress)) * (endPosition - startPosition);
        }
    }
}
