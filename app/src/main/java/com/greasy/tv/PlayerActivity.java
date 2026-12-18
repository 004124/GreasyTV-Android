package com.greasy.tv;

import android.app.Activity;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.MediaController;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

public class PlayerActivity extends Activity implements SurfaceHolder.Callback {
    private SurfaceView surface;
    private MediaPlayer player;
    private MediaController controller;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean prepared = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF000000);
        surface = new SurfaceView(this);
        root.addView(surface, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        String title = getIntent().getStringExtra("title");
        if (title != null && !title.isEmpty()) {
            TextView tv = new TextView(this);
            tv.setText(title);
            tv.setTextColor(0xFFFFFFFF);
            tv.setTextSize(16);
            tv.setPadding(32, 24, 32, 24);
            tv.setShadowLayer(6, 0, 2, 0xAA000000);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
            root.addView(tv, lp);
        }
        setContentView(root);
        surface.getHolder().addCallback(this);
    }

    private void startPlayer() {
        if (player == null) return;
        try {
            String url = getIntent().getStringExtra("url");
            Map<String, String> headers = new HashMap<>();
            headers.put("User-Agent", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36");
            String hj = getIntent().getStringExtra("headers");
            if (hj != null && !hj.isEmpty()) {
                JSONObject h = new JSONObject(hj);
                Iterator<String> keys = h.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    headers.put(k, h.optString(k));
                }
            }
            player.setDataSource(this, android.net.Uri.parse(url), headers);
            player.setOnPreparedListener(mp -> {
                prepared = true;
                controller.show();
                mp.start();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                main.post(() -> android.widget.Toast.makeText(this, "播放失败: " + what, android.widget.Toast.LENGTH_LONG).show());
                return true;
            });
            player.prepareAsync();
        } catch (Exception e) {
            android.widget.Toast.makeText(this, "播放失败: " + e.getMessage(), android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        player = new MediaPlayer();
        player.setDisplay(holder);
        controller = new MediaController(this);
        controller.setAnchorView(surface);
        controller.setMediaPlayer(new MediaController.MediaPlayerControl() {
            public void start() { if (prepared) player.start(); }
            public void pause() { if (prepared) player.pause(); }
            public int getDuration() { return prepared ? player.getDuration() : 0; }
            public int getCurrentPosition() { return prepared ? player.getCurrentPosition() : 0; }
            public void seekTo(int pos) { if (prepared) player.seekTo(pos); }
            public boolean isPlaying() { return prepared && player.isPlaying(); }
            public int getBufferPercentage() { return 0; }
            public boolean canPause() { return true; }
            public boolean canSeekBackward() { return true; }
            public boolean canSeekForward() { return true; }
            public int getAudioSessionId() { return prepared ? player.getAudioSessionId() : 0; }
        });
        surface.setOnClickListener(v -> controller.show());
        startPlayer();
    }

    @Override public void surfaceChanged(SurfaceHolder holder, int f, int w, int h) {}
    @Override public void surfaceDestroyed(SurfaceHolder holder) {
        if (player != null) { player.release(); player = null; prepared = false; }
    }
    @Override public void onBackPressed() {
        if (controller != null && controller.isShowing()) { controller.hide(); }
        super.onBackPressed();
    }
}
