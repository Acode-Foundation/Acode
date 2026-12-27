package com.foxdebug.acode.terminal;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.PowerManager;
import android.os.RemoteException;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.function.Consumer;


public class TerminalService extends Service {

    public static final int MSG_START_PROCESS = 1;
    public static final int MSG_WRITE_TO_PROCESS = 2;
    public static final int MSG_STOP_PROCESS = 3;
    public static final int MSG_IS_RUNNING = 4;
    public static final int MSG_EXEC = 5;
    public static final int MSG_LIST_PROCESSES = 6;
    public static final int MSG_REFRESH = 7;
    public static final int MSG_STOP_PROCESSES = 8;

    private static final long IDLE_DELAY_MS = 5000;

    public static final String ACTION_EXIT_SERVICE = "com.foxdebug.acode.ACTION_EXIT_SERVICE";
    public static final String ACTION_TOGGLE_WAKE_LOCK = "com.foxdebug.acode.ACTION_TOGGLE_WAKE_LOCK";

    /** Set by Executor, which sends MSG_REFRESH afterwards when the service is running. */
    static volatile boolean keepRunning = true;
    /** Something other than a process, such as a plugin, needs the app to keep running. */
    static volatile boolean held = false;
    /** Whether the system currently lets the app keep running behind other apps. */
    static volatile boolean inForeground = false;
    /** Told "exit" when the user stops everything, "suspend" when the service leaves the foreground. */
    static volatile Consumer<String> onStop;
    static volatile String sessionTitle = "";
    static volatile String sessionSummary = "";

    private final Map<String, Process> processes = new ConcurrentHashMap<>();
    private final Map<String, OutputStream> processInputs = new ConcurrentHashMap<>();
    /** Input for processes that are still starting. Removing an entry stops its process once it has started. */
    private final Map<String, List<String>> pendingInputs = new ConcurrentHashMap<>();
    private final Map<String, Messenger> clientMessengers = new ConcurrentHashMap<>();
    private final Map<String, ProcessDetails> processDetails = new ConcurrentHashMap<>();
    private final Map<String, Process> commands = new ConcurrentHashMap<>();
    /** Cleared by Exit at once, while the processes it stopped are still ending. */
    private final Set<String> activeWork = ConcurrentHashMap.newKeySet();
    private final java.util.concurrent.ExecutorService threadPool = Executors.newCachedThreadPool();

    private final Handler handler = new ServiceHandler();
    private final Messenger serviceMessenger = new Messenger(handler);
    private final Runnable leaveForeground = () -> {
        releaseWakeLock();
        stopForeground(STOP_FOREGROUND_REMOVE);
        if (!inForeground) return;
        inForeground = false;
        reportStop("suspend");
    };

    private PowerManager.WakeLock wakeLock;
    private boolean isWakeLockHeld = false;
    private long workStartedAt;
    private ProcessManager processManager;

    @Override
    public void onCreate() {
        super.onCreate();
        processManager = new ProcessManager(this);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return serviceMessenger.getBinder();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_EXIT_SERVICE.equals(action)) {
                stopEverything();
            } else if (ACTION_TOGGLE_WAKE_LOCK.equals(action)) {
                toggleWakeLock();
            }
        }
        // Processes die with the app, so a restarted service would have nothing to run.
        return START_NOT_STICKY;
    }

    private class ServiceHandler extends Handler {
        @Override
        public void handleMessage(Message msg) {
            Bundle bundle = msg.getData();
            String id = bundle.getString("id");
            Messenger clientMessenger = msg.replyTo;

            switch (msg.what) {
                case MSG_START_PROCESS:
                    String cmd = bundle.getString("cmd");
                    String alpine = bundle.getString("alpine");
                    clientMessengers.put(id, clientMessenger);
                    activeWork.add(id);
                    refreshForeground();
                    startProcess(id, cmd, "true".equals(alpine));
                    break;
                case MSG_WRITE_TO_PROCESS:
                    String input = bundle.getString("input");
                    writeToProcess(id, input);
                    break;
                case MSG_STOP_PROCESS:
                    stopProcess(id);
                    break;
                case MSG_IS_RUNNING:
                    isProcessRunning(id, clientMessenger);
                    break;
                case MSG_EXEC:
                    String execCmd = bundle.getString("cmd");
                    String execAlpine = bundle.getString("alpine");
                    clientMessengers.put(id, clientMessenger);
                    activeWork.add(id);
                    refreshForeground();
                    exec(id, execCmd, "true".equals(execAlpine));
                    break;
                case MSG_LIST_PROCESSES:
                    listProcesses(id, clientMessenger);
                    break;
                case MSG_REFRESH:
                    refreshForeground();
                    break;
                case MSG_STOP_PROCESSES:
                    stopProcesses();
                    break;
            }
        }
    }

    private void toggleWakeLock() {
        if (isWakeLockHeld) {
            releaseWakeLock();
        } else {
            acquireWakeLock();
        }
        refreshForeground();
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AcodeTerminal:WakeLock");
        }
        
        if (!isWakeLockHeld) {
            wakeLock.acquire();
            isWakeLockHeld = true;
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && isWakeLockHeld) {
            wakeLock.release();
            isWakeLockHeld = false;
        }
    }

    private void startProcess(String pid, String cmd, boolean useAlpine) {
        pendingInputs.put(pid, new ArrayList<>());
        threadPool.execute(() -> {
            try {
                ProcessBuilder builder = processManager.createProcessBuilder(cmd, useAlpine);
                Process process = builder.start();
                
                long pidVal = ProcessUtils.getPid(process);
                processes.put(pid, process);
                processDetails.put(pid, new ProcessDetails(cmd, useAlpine, pidVal));
                handler.post(() -> attachInput(pid, process));
                
                int exitCode = StreamHandler.streamUntilExit(
                    process,
                    line -> sendMessageToClient(pid, "stdout", line),
                    line -> sendMessageToClient(pid, "stderr", line)
                );
                sendMessageToClient(pid, "exit", String.valueOf(exitCode));
                cleanup(pid);
            } catch (InterruptedException e) {
                e.printStackTrace();
            } catch (IOException e) {
                e.printStackTrace();
                sendMessageToClient(pid, "stderr", "Failed to start process: " + e.getMessage());
                sendMessageToClient(pid, "exit", "1");
                cleanup(pid);
            }
        });
    }

    private void exec(String execId, String cmd, boolean useAlpine) {
        threadPool.execute(() -> {
            try {
                Process process = processManager.createProcessBuilder(cmd, useAlpine).start();
                commands.put(execId, process);
                // Exit may have run before the command was listed.
                if (!activeWork.contains(execId)) ProcessUtils.killProcessTree(process);
                ProcessManager.ExecResult result = ProcessManager.readResult(process);
                
                if (result.isSuccess()) {
                    sendExecResultToClient(execId, true, result.stdout);
                } else {
                    sendExecResultToClient(execId, false, result.getErrorMessage());
                }
                
                cleanup(execId);
            } catch (Exception e) {
                sendExecResultToClient(execId, false, "Exception: " + e.getMessage());
                cleanup(execId);
            }
        });
    }

    private void sendMessageToClient(String id, String action, String data) {
        Messenger clientMessenger = clientMessengers.get(id);
        if (clientMessenger != null) {
            try {
                Message msg = Message.obtain();
                Bundle bundle = new Bundle();
                bundle.putString("id", id);
                bundle.putString("action", action);
                bundle.putString("data", data);
                msg.setData(bundle);
                clientMessenger.send(msg);
            } catch (RemoteException e) {
                cleanup(id);
            }
        }
    }

    private void sendExecResultToClient(String id, boolean isSuccess, String data) {
        Messenger clientMessenger = clientMessengers.get(id);
        if (clientMessenger != null) {
            try {
                Message msg = Message.obtain();
                Bundle bundle = new Bundle();
                bundle.putString("id", id);
                bundle.putString("action", "exec_result");
                bundle.putString("data", data);
                bundle.putBoolean("isSuccess", isSuccess);
                msg.setData(bundle);
                clientMessenger.send(msg);
            } catch (RemoteException e) {
                cleanup(id);
            }
        }
    }

    private void attachInput(String pid, Process process) {
        List<String> inputs = pendingInputs.remove(pid);
        if (inputs == null) {
            if (ProcessUtils.isAlive(process)) ProcessUtils.killProcessTree(process);
            return;
        }
        processInputs.put(pid, process.getOutputStream());
        inputs.forEach(input -> writeToProcess(pid, input));
    }

    private void writeToProcess(String pid, String input) {
        List<String> inputs = pendingInputs.get(pid);
        if (inputs != null) {
            inputs.add(input);
            return;
        }
        try {
            OutputStream os = processInputs.get(pid);
            if (os != null) {
                StreamHandler.writeToStream(os, input);
            }
        } catch (IOException e) {
            e.printStackTrace();
        }
    }

    private void stopProcesses() {
        pendingInputs.clear();
        processes.values().forEach(ProcessUtils::killProcessTree);
    }

    private void stopProcess(String pid) {
        pendingInputs.remove(pid);
        Process process = processes.get(pid);
        if (process != null) {
            ProcessUtils.killProcessTree(process);
            cleanup(pid);
        }
    }

    private void listProcesses(String requestId, Messenger clientMessenger) {
        JSONArray result = new JSONArray();

        for (Map.Entry<String, Process> entry : processes.entrySet()) {
            String id = entry.getKey();
            Process process = entry.getValue();
            if (!ProcessUtils.isAlive(process)) continue;

            ProcessDetails details = processDetails.get(id);
            if (details == null) continue;

            try {
                JSONObject item = new JSONObject();
                item.put("id", id);
                item.put("command", details.command);
                item.put("alpine", details.alpine);
                item.put("startedAt", details.startedAt);
                item.put("pid", details.pid);
                result.put(item);
            } catch (JSONException ignored) {
                // These values are generated internally and should always serialize.
            }
        }

        try {
            Message reply = Message.obtain();
            Bundle bundle = new Bundle();
            bundle.putString("id", requestId);
            bundle.putString("action", "listProcesses");
            bundle.putString("data", result.toString());
            reply.setData(bundle);
            clientMessenger.send(reply);
        } catch (RemoteException ignored) {
            // The requesting WebView is no longer available.
        }
    }

   private void isProcessRunning(String pid, Messenger clientMessenger) {
    boolean running =
        processes.containsKey(pid) &&
        ProcessUtils.isAlive(processes.get(pid));

    try {
        Message reply = Message.obtain();
        Bundle bundle = new Bundle();
        bundle.putString("id", pid);
        bundle.putString("action", "isRunning");
        bundle.putString("data", running ? "running" : "stopped");
        reply.setData(bundle);
        clientMessenger.send(reply);
    } catch (RemoteException e) {
        // nothing else to do
    }
}


    private void cleanup(String id) {
        processes.remove(id);
        processInputs.remove(id);
        pendingInputs.remove(id);
        clientMessengers.remove(id);
        processDetails.remove(id);
        commands.remove(id);
        activeWork.remove(id);
        handler.post(this::refreshForeground);
    }

    private static class ProcessDetails {
        final String command;
        final boolean alpine;
        final long startedAt;
        final long pid;

        ProcessDetails(String command, boolean alpine, long pid) {
            this.command = command;
            this.alpine = alpine;
            this.startedAt = System.currentTimeMillis();
            this.pid = pid;
        }
    }

    /** Holds the foreground only while something needs it, so an idle service never keeps the app alive. */
    private void refreshForeground() {
        // Processes killed by onDestroy end a moment later, when a new service may already be running.
        if (threadPool.isShutdown()) return;
        handler.removeCallbacks(leaveForeground);
        if (held || (keepRunning && !activeWork.isEmpty())) {
            enterForeground();
        } else if (keepRunning) {
            handler.postDelayed(leaveForeground, IDLE_DELAY_MS);
        } else {
            leaveForeground.run();
        }
    }

    private void enterForeground() {
        if (!inForeground) workStartedAt = System.currentTimeMillis();
        try {
            startForeground(TerminalNotification.ID,
                TerminalNotification.build(this, sessionTitle, sessionSummary, workStartedAt, isWakeLockHeld));
            inForeground = true;
        } catch (IllegalStateException error) {
            // Android 12+ refuses this when the work was started from the background.
            Log.w("TerminalService", "Could not enter the foreground", error);
            reportStop("suspend");
        }
    }

    private void stopEverything() {
        activeWork.clear();
        stopProcesses();
        commands.values().forEach(ProcessUtils::killProcessTree);
        held = false;
        leaveForeground.run();
        stopSelf();
        reportStop("exit");
    }

    private static void reportStop(String reason) {
        Consumer<String> listener = onStop;
        if (listener != null) listener.accept(reason);
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        leaveForeground.run();
        super.onDestroy();

        stopProcesses();

        processes.clear();
        processInputs.clear();
        clientMessengers.clear();
        processDetails.clear();
        commands.clear();
        activeWork.clear();
        threadPool.shutdown();
    }
}
