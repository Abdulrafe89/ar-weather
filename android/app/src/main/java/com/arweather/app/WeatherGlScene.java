package com.arweather.app;

import android.graphics.Bitmap;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.os.SystemClock;
import android.util.Log;
import android.view.Surface;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

final class WeatherGlScene {
    private static final String TAG = "ARWeatherGL";
    private static final float RENDER_SCALE = .46f;
    private static final String VERTEX_SHADER =
            "attribute vec2 aPosition;\n" +
            "attribute vec2 aUv;\n" +
            "varying vec2 vUv;\n" +
            "void main(){ vUv=aUv; gl_Position=vec4(aPosition,0.0,1.0); }\n";

    private static final String SCENE_FRAGMENT_SHADER =
            "precision mediump float;\n" +
            "varying vec2 vUv;\n" +
            "uniform float uTime,uAspect,uDay,uNight,uWarm,uSunX,uSunY,uMoonX,uMoonY;\n" +
            "uniform float uPhase,uFromPhase,uPhaseMix,uOffset,uHasAtlas,uPanelAspect;\n" +
            "uniform sampler2D uAtlas;\n" +
            "float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }\n" +
            "float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); float a=hash(i),b=hash(i+vec2(1.0,0.0)),c=hash(i+vec2(0.0,1.0)),d=hash(i+vec2(1.0,1.0)); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }\n" +
            "float cloudFbm(vec2 p){ return noise(p)*.625+noise(p*2.03+vec2(8.1,17.2))*.25+noise(p*4.06+vec2(3.4,6.8))*.125; }\n" +
            "vec3 phaseTop(float p){ if(p<.5)return vec3(.18,.29,.43); if(p<1.5)return vec3(.12,.36,.58); if(p<2.5)return vec3(.20,.22,.34); return vec3(.025,.045,.095); }\n" +
            "vec3 phaseMid(float p){ if(p<.5)return vec3(.48,.43,.55); if(p<1.5)return vec3(.40,.63,.77); if(p<2.5)return vec3(.52,.34,.40); return vec3(.075,.11,.19); }\n" +
            "vec3 phaseLow(float p){ if(p<.5)return vec3(.84,.59,.48); if(p<1.5)return vec3(.72,.79,.76); if(p<2.5)return vec3(.83,.43,.31); return vec3(.20,.21,.28); }\n" +
            "float ridge(float x,float scale,float seed,float base,float amp){ float n=.5+.24*sin(x*scale+seed)+.15*sin(x*scale*2.11+seed*2.0)+.07*sin(x*scale*4.31+seed*3.0); float r=1.0-abs(n*2.0-1.0); return base+amp*(r-.43); }\n" +
            "vec3 sceneColor(vec2 uv){\n" +
            "  vec3 top=mix(phaseTop(uFromPhase),phaseTop(uPhase),uPhaseMix);\n" +
            "  vec3 mid=mix(phaseMid(uFromPhase),phaseMid(uPhase),uPhaseMix);\n" +
            "  vec3 low=mix(phaseLow(uFromPhase),phaseLow(uPhase),uPhaseMix);\n" +
            "  vec3 col=mix(low,mid,smoothstep(.31,.66,uv.y));\n" +
            "  col=mix(col,top,smoothstep(.58,.98,uv.y));\n" +
            "  vec2 photoUv=vec2(.5)+(uv-.5)*vec2(min(1.0,uAspect/uPanelAspect),min(1.0,uPanelAspect/uAspect));\n" +
            "  photoUv.x=clamp(photoUv.x+.002*sin(uTime*.08)+uOffset*.006,.006,.994);\n" +
            "  photoUv.y=clamp(photoUv.y+.0015*cos(uTime*.06),.004,.996);\n" +
            "  float fromX=(uFromPhase+mix(.012,.988,photoUv.x))*.25;\n" +
            "  float toX=(uPhase+mix(.012,.988,photoUv.x))*.25;\n" +
            "  vec3 fromPhoto=texture2D(uAtlas,vec2(fromX,1.0-photoUv.y)).rgb;\n" +
            "  vec3 toPhoto=texture2D(uAtlas,vec2(toX,1.0-photoUv.y)).rgb;\n" +
            "  vec3 photo=mix(fromPhoto,toPhoto,uPhaseMix);\n" +
            "  float procedural=1.0-uHasAtlas;\n" +
            "  col=mix(col,photo,uHasAtlas);\n" +
            "  float sunDist=length((uv-vec2(uSunX,uSunY))*vec2(uAspect,1.0));\n" +
            "  col+=vec3(1.0,.48,.23)*exp(-sunDist*12.0)*uDay*mix(.25,.045,uHasAtlas);\n" +
            "  col+=vec3(.95,.38,.22)*exp(-sunDist*4.4)*uWarm*mix(.13,.035,uHasAtlas);\n" +
            "  if(uv.y>.38 && uv.y<.91){\n" +
            "    vec2 cp=vec2((uv.x+uTime*.0022)*4.2,uv.y*3.1);\n" +
            "    float n=cloudFbm(cp);\n" +
            "    float band=smoothstep(.38,.53,uv.y)*(1.0-smoothstep(.78,.91,uv.y));\n" +
            "    float cloud=smoothstep(.53,.73,n+uWarm*.025)*band;\n" +
            "    float silver=.82+.18*noise(cp*5.0);\n" +
            "    vec3 cloudDay=mix(vec3(.38,.48,.60),vec3(.88,.91,.92),uDay);\n" +
            "    cloudDay=mix(cloudDay,vec3(.98,.65,.46),uWarm*.46);\n" +
            "    vec3 cloudNight=vec3(.18,.24,.37);\n" +
            "    vec3 cloudColor=mix(cloudDay,cloudNight,uNight*.84)*silver;\n" +
            "    col=mix(col,cloudColor,cloud*.82*mix(1.0,.20,uHasAtlas));\n" +
            "  }\n" +
            "  vec2 cell=floor(uv*vec2(122.0,86.0));\n" +
            "  float star=step(.9965,hash(cell));\n" +
            "  float twinkle=.42+.58*sin(uTime*1.4+hash(cell+9.0)*6.28);\n" +
            "  col+=vec3(.68,.78,1.0)*star*twinkle*uNight*smoothstep(.36,.52,uv.y)*mix(1.0,.18,uHasAtlas);\n" +
            "  float x=uv.x+uOffset*.035+sin(uTime*.035)*.0015;\n" +
            "  float hFar=ridge(x,4.1,1.7,.405,.075);\n" +
            "  float hMid=ridge(x,5.7,7.2,.315,.105);\n" +
            "  float hNear=ridge(x,8.4,13.4,.235,.067);\n" +
            "  float nFar=.5+.5*sin(x*26.0+uv.y*4.0)*sin(uv.y*38.0-x*9.0);\n" +
            "  float lightSide=clamp(.52+(uSunX-x)*.42,.22,.82);\n" +
            "  vec3 farColor=mix(vec3(.14,.22,.34),vec3(.43,.50,.56),uDay);\n" +
            "  farColor=mix(farColor,vec3(.13,.16,.24),uNight*.38);\n" +
            "  farColor*=.70+nFar*.40+lightSide*.16;\n" +
            "  float farMask=smoothstep(-.003,.004,hFar-uv.y)*procedural;\n" +
            "  col=mix(col,farColor,farMask);\n" +
            "  float snowFar=(1.0-smoothstep(.012,.038,hFar-uv.y))*step(uv.y,hFar)*smoothstep(.28,.68,nFar)*procedural;\n" +
            "  col=mix(col,vec3(.78,.83,.84),snowFar*.74);\n" +
            "  float nMid=.5+.5*sin(x*34.0+uv.y*7.0+2.0)*sin(uv.y*49.0-x*14.0);\n" +
            "  vec3 midColor=mix(vec3(.075,.13,.22),vec3(.25,.34,.35),uDay);\n" +
            "  midColor=mix(midColor,vec3(.045,.07,.13),uNight*.42);\n" +
            "  midColor*=.65+nMid*.44+lightSide*.19;\n" +
            "  col=mix(col,midColor,smoothstep(-.002,.004,hMid-uv.y)*procedural);\n" +
            "  float snowMid=(1.0-smoothstep(.009,.031,hMid-uv.y))*step(uv.y,hMid)*smoothstep(.50,.76,nMid)*procedural;\n" +
            "  col=mix(col,vec3(.84,.88,.88),snowMid*.70);\n" +
            "  float nNear=.5+.5*sin(x*46.0+uv.y*9.0+7.0)*sin(uv.y*64.0-x*20.0);\n" +
            "  vec3 nearColor=mix(vec3(.035,.082,.105),vec3(.10,.23,.15),uDay);\n" +
            "  nearColor=mix(nearColor,vec3(.025,.05,.075),uNight*.35);\n" +
            "  nearColor*=.66+nNear*.48+lightSide*.16;\n" +
            "  col=mix(col,nearColor,smoothstep(-.002,.004,hNear-uv.y)*procedural);\n" +
            "  float waterLine=.255+.007*sin(uv.x*8.0+uTime*.12);\n" +
            "  if(uv.y<waterLine){\n" +
            "    float depth=clamp(uv.y/waterLine,0.0,1.0);\n" +
            "    vec3 water=mix(vec3(.018,.045,.079),vec3(.20,.31,.34),uDay);\n" +
            "    water=mix(water,vec3(.025,.047,.083),uNight*.48);\n" +
            "    water*=.62+depth*.42;\n" +
            "    float ripple=sin(uv.x*210.0+uTime*1.8+sin(uv.y*54.0+uTime)*1.3);\n" +
            "    float reflection=exp(-abs(uv.x-uSunX)*19.0)*exp(-abs(uv.y-.17)*8.0)*uDay;\n" +
            "    float moonReflection=exp(-abs(uv.x-uMoonX)*23.0)*exp(-abs(uv.y-.17)*7.0)*uNight;\n" +
            "    float glint=smoothstep(.25,.95,ripple)*(.08+.30*reflection+.22*moonReflection);\n" +
            "    water+=vec3(.68,.74,.71)*glint;\n" +
            "    water+=vec3(.9,.52,.31)*reflection*smoothstep(.45,.95,ripple)*.42;\n" +
            "    water+=vec3(.46,.61,.88)*moonReflection*smoothstep(.42,.95,ripple)*.25;\n" +
            "    col=mix(col,water,(1.0-smoothstep(waterLine-.005,waterLine+.005,uv.y))*procedural);\n" +
            "  }\n" +
            "  float photoWater=(1.0-smoothstep(.22,.31,uv.y))*uHasAtlas;\n" +
            "  float photoRipple=sin(uv.x*194.0+uTime*1.7+sin(uv.y*89.0+uTime)*1.5);\n" +
            "  float photoGlint=smoothstep(.48,.98,photoRipple)*max(0.0,.35+.65*sin(uTime*.4+uv.x*8.0));\n" +
            "  col+=vec3(.24,.31,.33)*photoWater*photoGlint*.075;\n" +
            "  vec2 sunP=(uv-vec2(uSunX,uSunY))*vec2(uAspect,1.0);\n" +
            "  float sunR=length(sunP);\n" +
            "  float sunRadius=.034;\n" +
            "  if(sunR<sunRadius){\n" +
            "    vec2 q=sunP/sunRadius;\n" +
            "    vec3 normal=normalize(vec3(q,sqrt(max(.015,1.0-dot(q,q)))));\n" +
            "    vec3 light=normalize(vec3(-.34,.52,.82));\n" +
            "    float shade=.56+.44*max(dot(normal,light),0.0);\n" +
            "    vec3 sphere=mix(vec3(.91,.39,.12),vec3(1.0,.91,.66),shade);\n" +
            "    col=mix(col,sphere,(1.0-smoothstep(sunRadius-.001,sunRadius+.001,sunR))*smoothstep(.04,.35,uDay)*procedural);\n" +
            "  }\n" +
            "  vec2 moonP=(uv-vec2(uMoonX,uMoonY))*vec2(uAspect,1.0);\n" +
            "  float moonR=length(moonP);\n" +
            "  float moonRadius=.022;\n" +
            "  if(moonR<moonRadius){\n" +
            "    vec2 q=moonP/moonRadius;\n" +
            "    vec3 normal=normalize(vec3(q,sqrt(max(.015,1.0-dot(q,q)))));\n" +
            "    float shade=.42+.58*max(dot(normal,normalize(vec3(-.48,.44,.76))),0.0);\n" +
            "    float crater=(.5+.5*sin(q.x*8.0+q.y*4.0)*sin(q.y*11.0-q.x*7.0))*.12;\n" +
            "    vec3 sphere=vec3(.73,.80,.94)*shade-crater;\n" +
            "    col=mix(col,sphere,(1.0-smoothstep(moonRadius-.001,moonRadius+.001,moonR))*uNight*procedural);\n" +
            "  }\n" +
            "  float grain=(hash(gl_FragCoord.xy+uTime)-.5)*.018*mix(1.0,.25,uHasAtlas);\n" +
            "  return clamp(col+grain,0.0,1.0);\n" +
            "}\n" +
            "void main(){ gl_FragColor=vec4(sceneColor(vUv),1.0); }\n";

    private static final String BLIT_FRAGMENT_SHADER =
            "precision mediump float;\n" +
            "varying vec2 vUv;\n" +
            "uniform sampler2D uTexture;\n" +
            "void main(){ gl_FragColor=texture2D(uTexture,vUv); }\n";

    private final FloatBuffer quad;
    private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
    private EGLContext context = EGL14.EGL_NO_CONTEXT;
    private EGLSurface windowSurface = EGL14.EGL_NO_SURFACE;
    private EGLConfig config;
    private Surface surfaceHandle;
    private volatile boolean surfaceDirty = true;
    private boolean disabled;
    private int surfaceWidth;
    private int surfaceHeight;
    private int renderWidth;
    private int renderHeight;
    private int sceneProgram;
    private int blitProgram;
    private int sceneTexture;
    private int atlasTexture;
    private int framebuffer;
    private int aPositionScene;
    private int aUvScene;
    private int aPositionBlit;
    private int aUvBlit;
    private int uTexture;
    private int uTime;
    private int uAspect;
    private int uDay;
    private int uNight;
    private int uWarm;
    private int uSunX;
    private int uSunY;
    private int uMoonX;
    private int uMoonY;
    private int uPhase;
    private int uFromPhase;
    private int uPhaseMix;
    private int uOffset;
    private int uAtlas;
    private int uHasAtlas;
    private int uPanelAspect;
    private long lastAnimationMillis;
    private float animationSeconds;

    WeatherGlScene() {
        float[] vertices = {
                -1f, -1f, 0f, 0f,  1f, -1f, 1f, 0f, -1f, 1f, 0f, 1f,
                -1f, 1f, 0f, 1f,  1f, -1f, 1f, 0f,  1f, 1f, 1f, 1f
        };
        quad = ByteBuffer.allocateDirect(vertices.length * 4)
                .order(ByteOrder.nativeOrder()).asFloatBuffer();
        quad.put(vertices).position(0);
    }

    void markSurfaceChanged() {
        surfaceDirty = true;
    }

    boolean draw(Surface surface, int width, int height, long now, long animationMillis,
                 float sunX, float sunY, float moonX, float moonY, float solarAltitude,
                 int phase, int fromPhase, float phaseMix, float pageOffset, Bitmap wallpaper) {
        if (disabled || width <= 0 || height <= 0 || surface == null || !surface.isValid()) return false;
        try {
            if (!ensureCurrent(surface, width, height)) {
                disableWithCanvasFallback("EGL initialization failed", null);
                return false;
            }
            if (!uploadWallpaperIfNeeded(wallpaper)) {
                disableWithCanvasFallback("Wallpaper texture unavailable", null);
                return false;
            }

            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, framebuffer);
            GLES20.glViewport(0, 0, renderWidth, renderHeight);
            GLES20.glDisable(GLES20.GL_BLEND);
            GLES20.glClearColor(.02f, .035f, .07f, 1f);
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
            GLES20.glUseProgram(sceneProgram);
            setQuad(aPositionScene, aUvScene);

            float daylight = clamp((solarAltitude + 8f) / 15f);
            daylight = daylight * daylight * (3f - 2f * daylight);
            float night = 1f - daylight;
            float currentWarm = (phase == 0 || phase == 2) ? 1f : 0f;
            float previousWarm = (fromPhase == 0 || fromPhase == 2) ? 1f : 0f;
            float warm = previousWarm + (currentWarm - previousWarm) * clamp(phaseMix);
            if (lastAnimationMillis == 0L) lastAnimationMillis = animationMillis;
            long animationDelta = Math.max(0L, Math.min(100L, animationMillis - lastAnimationMillis));
            animationSeconds += animationDelta / 1000f;
            lastAnimationMillis = animationMillis;
            GLES20.glUniform1f(uTime, animationSeconds);
            GLES20.glUniform1f(uAspect, width / (float) height);
            GLES20.glUniform1f(uDay, daylight);
            GLES20.glUniform1f(uNight, night);
            GLES20.glUniform1f(uWarm, warm);
            GLES20.glUniform1f(uSunX, sunX);
            GLES20.glUniform1f(uSunY, sunY);
            GLES20.glUniform1f(uMoonX, moonX);
            GLES20.glUniform1f(uMoonY, moonY);
            GLES20.glUniform1f(uPhase, phase);
            GLES20.glUniform1f(uFromPhase, fromPhase);
            GLES20.glUniform1f(uPhaseMix, clamp(phaseMix));
            GLES20.glUniform1f(uOffset, pageOffset);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, atlasTexture);
            GLES20.glUniform1i(uAtlas, 1);
            GLES20.glUniform1f(uHasAtlas, atlasTexture == 0 ? 0f : 1f);
            GLES20.glUniform1f(uPanelAspect, wallpaper != null && wallpaper.getHeight() > 0
                    ? wallpaper.getWidth() / (4f * wallpaper.getHeight()) : .444f);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6);

            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
            GLES20.glViewport(0, 0, width, height);
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
            GLES20.glUseProgram(blitProgram);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, sceneTexture);
            GLES20.glUniform1i(uTexture, 0);
            setQuad(aPositionBlit, aUvBlit);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6);

            if (!EGL14.eglSwapBuffers(display, windowSurface)) {
                surfaceDirty = true;
                return true;
            }
            return true;
        } catch (RuntimeException error) {
            disableWithCanvasFallback("GPU scene failed", error);
            return false;
        }
    }

    private boolean ensureCurrent(Surface surface, int width, int height) {
        if (display == EGL14.EGL_NO_DISPLAY) {
            display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            if (display == EGL14.EGL_NO_DISPLAY) return false;
            int[] versions = new int[2];
            if (!EGL14.eglInitialize(display, versions, 0, versions, 1)) return false;
            int[] configAttributes = {
                    EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                    EGL14.EGL_RED_SIZE, 8,
                    EGL14.EGL_GREEN_SIZE, 8,
                    EGL14.EGL_BLUE_SIZE, 8,
                    EGL14.EGL_ALPHA_SIZE, 8,
                    EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
                    EGL14.EGL_NONE
            };
            EGLConfig[] configs = new EGLConfig[1];
            int[] count = new int[1];
            if (!EGL14.eglChooseConfig(display, configAttributes, 0, configs, 0, 1, count, 0)
                    || count[0] == 0) return false;
            config = configs[0];
            int[] contextAttributes = {
                    EGL14.EGL_CONTEXT_CLIENT_VERSION, 2,
                    EGL14.EGL_NONE
            };
            context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT,
                    contextAttributes, 0);
            if (context == EGL14.EGL_NO_CONTEXT) return false;
        }

        if (surfaceDirty || windowSurface == EGL14.EGL_NO_SURFACE
                || surfaceHandle != surface || surfaceWidth != width || surfaceHeight != height) {
            destroyWindowSurface();
            windowSurface = EGL14.eglCreateWindowSurface(display, config, surface,
                    new int[] { EGL14.EGL_NONE }, 0);
            if (windowSurface == EGL14.EGL_NO_SURFACE) return false;
            surfaceHandle = surface;
            surfaceWidth = width;
            surfaceHeight = height;
            surfaceDirty = false;
            if (!EGL14.eglMakeCurrent(display, windowSurface, windowSurface, context)) return false;
            if (sceneProgram == 0) {
                sceneProgram = buildProgram(VERTEX_SHADER, SCENE_FRAGMENT_SHADER);
                blitProgram = buildProgram(VERTEX_SHADER, BLIT_FRAGMENT_SHADER);
                if (sceneProgram == 0 || blitProgram == 0) return false;
                resolveLocations();
            }
            createRenderTarget(width, height);
        }
        return EGL14.eglMakeCurrent(display, windowSurface, windowSurface, context);
    }

    private void createRenderTarget(int width, int height) {
        deleteRenderTarget();
        float scale = Math.min(RENDER_SCALE, Math.min(768f / width, 1600f / height));
        renderWidth = Math.max(1, Math.round(width * scale));
        renderHeight = Math.max(1, Math.round(height * scale));

        int[] ids = new int[1];
        GLES20.glGenTextures(1, ids, 0);
        sceneTexture = ids[0];
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, sceneTexture);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA,
                renderWidth, renderHeight, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);

        GLES20.glGenFramebuffers(1, ids, 0);
        framebuffer = ids[0];
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, framebuffer);
        GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0,
                GLES20.GL_TEXTURE_2D, sceneTexture, 0);
        int status = GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER);
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
        if (status != GLES20.GL_FRAMEBUFFER_COMPLETE) {
            deleteRenderTarget();
            throw new IllegalStateException("Offscreen scene buffer is unavailable");
        }
    }

    private void resolveLocations() {
        aPositionScene = GLES20.glGetAttribLocation(sceneProgram, "aPosition");
        aUvScene = GLES20.glGetAttribLocation(sceneProgram, "aUv");
        aPositionBlit = GLES20.glGetAttribLocation(blitProgram, "aPosition");
        aUvBlit = GLES20.glGetAttribLocation(blitProgram, "aUv");
        uTexture = GLES20.glGetUniformLocation(blitProgram, "uTexture");
        uTime = GLES20.glGetUniformLocation(sceneProgram, "uTime");
        uAspect = GLES20.glGetUniformLocation(sceneProgram, "uAspect");
        uDay = GLES20.glGetUniformLocation(sceneProgram, "uDay");
        uNight = GLES20.glGetUniformLocation(sceneProgram, "uNight");
        uWarm = GLES20.glGetUniformLocation(sceneProgram, "uWarm");
        uSunX = GLES20.glGetUniformLocation(sceneProgram, "uSunX");
        uSunY = GLES20.glGetUniformLocation(sceneProgram, "uSunY");
        uMoonX = GLES20.glGetUniformLocation(sceneProgram, "uMoonX");
        uMoonY = GLES20.glGetUniformLocation(sceneProgram, "uMoonY");
        uPhase = GLES20.glGetUniformLocation(sceneProgram, "uPhase");
        uFromPhase = GLES20.glGetUniformLocation(sceneProgram, "uFromPhase");
        uPhaseMix = GLES20.glGetUniformLocation(sceneProgram, "uPhaseMix");
        uOffset = GLES20.glGetUniformLocation(sceneProgram, "uOffset");
        uAtlas = GLES20.glGetUniformLocation(sceneProgram, "uAtlas");
        uHasAtlas = GLES20.glGetUniformLocation(sceneProgram, "uHasAtlas");
        uPanelAspect = GLES20.glGetUniformLocation(sceneProgram, "uPanelAspect");
    }

    private boolean uploadWallpaperIfNeeded(Bitmap wallpaper) {
        if (wallpaper == null || wallpaper.isRecycled()) return true;
        if (atlasTexture != 0) return true;
        int[] ids = new int[1];
        GLES20.glGenTextures(1, ids, 0);
        atlasTexture = ids[0];
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, atlasTexture);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, wallpaper, 0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, 0);
        if (GLES20.glGetError() != GLES20.GL_NO_ERROR) {
            GLES20.glDeleteTextures(1, ids, 0);
            atlasTexture = 0;
            Log.w(TAG, "Wallpaper texture upload failed; switching to the bitmap renderer");
            return false;
        }
        return atlasTexture != 0;
    }

    private void setQuad(int position, int uv) {
        GLES20.glEnableVertexAttribArray(position);
        GLES20.glEnableVertexAttribArray(uv);
        quad.position(0);
        GLES20.glVertexAttribPointer(position, 2, GLES20.GL_FLOAT, false, 16, quad);
        quad.position(2);
        GLES20.glVertexAttribPointer(uv, 2, GLES20.GL_FLOAT, false, 16, quad);
        quad.position(0);
    }

    private int buildProgram(String vertexSource, String fragmentSource) {
        int vertex = compileShader(GLES20.GL_VERTEX_SHADER, vertexSource);
        int fragment = compileShader(GLES20.GL_FRAGMENT_SHADER, fragmentSource);
        if (vertex == 0 || fragment == 0) return 0;
        int program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, vertex);
        GLES20.glAttachShader(program, fragment);
        GLES20.glBindAttribLocation(program, 0, "aPosition");
        GLES20.glBindAttribLocation(program, 1, "aUv");
        GLES20.glLinkProgram(program);
        int[] status = new int[1];
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, status, 0);
        GLES20.glDeleteShader(vertex);
        GLES20.glDeleteShader(fragment);
        if (status[0] == 0) {
            Log.e(TAG, "Shader link failed: " + GLES20.glGetProgramInfoLog(program));
            GLES20.glDeleteProgram(program);
            return 0;
        }
        return program;
    }

    private int compileShader(int type, String source) {
        int shader = GLES20.glCreateShader(type);
        GLES20.glShaderSource(shader, source);
        GLES20.glCompileShader(shader);
        int[] status = new int[1];
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0);
        if (status[0] == 0) {
            Log.e(TAG, "Shader compile failed: " + GLES20.glGetShaderInfoLog(shader));
            GLES20.glDeleteShader(shader);
            return 0;
        }
        return shader;
    }

    void releaseSurface() {
        if (display != EGL14.EGL_NO_DISPLAY && windowSurface != EGL14.EGL_NO_SURFACE) {
            EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE,
                    EGL14.EGL_NO_CONTEXT);
            EGL14.eglDestroySurface(display, windowSurface);
        }
        windowSurface = EGL14.EGL_NO_SURFACE;
        surfaceHandle = null;
        surfaceDirty = true;
    }

    void release() {
        if (display != EGL14.EGL_NO_DISPLAY && context != EGL14.EGL_NO_CONTEXT
                && windowSurface != EGL14.EGL_NO_SURFACE) {
            EGL14.eglMakeCurrent(display, windowSurface, windowSurface, context);
            deleteRenderTarget();
            if (sceneProgram != 0) GLES20.glDeleteProgram(sceneProgram);
            if (blitProgram != 0) GLES20.glDeleteProgram(blitProgram);
            if (atlasTexture != 0) GLES20.glDeleteTextures(1, new int[] { atlasTexture }, 0);
            atlasTexture = 0;
            sceneProgram = 0;
            blitProgram = 0;
            releaseSurface();
        }
        if (display != EGL14.EGL_NO_DISPLAY) {
            if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context);
            EGL14.eglTerminate(display);
        }
        display = EGL14.EGL_NO_DISPLAY;
        context = EGL14.EGL_NO_CONTEXT;
        windowSurface = EGL14.EGL_NO_SURFACE;
        sceneProgram = 0;
        blitProgram = 0;
        framebuffer = 0;
        sceneTexture = 0;
    }

    private void destroyWindowSurface() {
        if (display != EGL14.EGL_NO_DISPLAY && windowSurface != EGL14.EGL_NO_SURFACE) {
            EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE,
                    EGL14.EGL_NO_CONTEXT);
            EGL14.eglDestroySurface(display, windowSurface);
        }
        windowSurface = EGL14.EGL_NO_SURFACE;
        surfaceHandle = null;
    }

    private void deleteRenderTarget() {
        if (framebuffer != 0) {
            GLES20.glDeleteFramebuffers(1, new int[] { framebuffer }, 0);
            framebuffer = 0;
        }
        if (sceneTexture != 0) {
            GLES20.glDeleteTextures(1, new int[] { sceneTexture }, 0);
            sceneTexture = 0;
        }
    }

    private void disableWithCanvasFallback(String message, RuntimeException error) {
        disabled = true;
        if (error == null) Log.w(TAG, message);
        else Log.w(TAG, message, error);
        release();
    }

    private float clamp(float value) {
        return Math.max(0f, Math.min(1f, value));
    }
}
