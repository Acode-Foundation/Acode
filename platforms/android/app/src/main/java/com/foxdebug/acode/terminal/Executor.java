package com.foxdebug.acode.terminal;

import com.foxdebug.acode.runtime.*;
import org.json.*;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Log;

import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import android.app.Activity;

import java.net.ServerSocket;



public class Executor extends Service {

    private Messenger serviceMessenger;
    private boolean isServiceBound;
    private boolean isServiceBinding; // Track if binding is in progress
    private Context context;
    private Activity activity;
    private final Messenger handlerMessenger = new Messenger(new IncomingHandler());
    private CountDownLatch serviceConnectedLatch;
    private Consumer<String> stopListener;
    private final java.util.Map<String, Callback> callbackContextMap = new java.util.concurrent.ConcurrentHashMap<>();

    private static final int REQUEST_POST_NOTIFICATIONS = 1001;
    
    
    
    private void askNotificationPermission(Activity context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(
                    context, Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED) {
            } else if (ActivityCompat.shouldShowRequestPermissionRationale(
                    context, Manifest.permission.POST_NOTIFICATIONS)) {
                ActivityCompat.requestPermissions(
                        context,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST_POST_NOTIFICATIONS
                );
            } else {
                ActivityCompat.requestPermissions(
                        context,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST_POST_NOTIFICATIONS
                );
            }
        }
    }

    @Override
    public void initialize(BridgeContext bridgeContext) {
        super.initialize(bridgeContext);
        this.context = host.getContext();
        this.activity = host.getActivity();
        askNotificationPermission(activity);
        
        // Don't bind service immediately - wait until needed
        Log.d("Executor", "Plugin initialized - service will be started when needed");
    }

    /**
     * Ensure service is bound and ready for communication
     * Returns true if service is ready, false if binding failed
     */
    private boolean ensureServiceBound(Callback callbackContext) {
        // If already bound, return immediately
        if (isServiceBound && serviceMessenger != null) {
            return true;
        }

        // If binding is already in progress, wait for it
        if (isServiceBinding) {
            try {
                if (serviceConnectedLatch != null && 
                    serviceConnectedLatch.await(10, TimeUnit.SECONDS)) {
                    return isServiceBound;
                } else {
                    callbackContext.error("Service binding timeout");
                    return false;
                }
            } catch (InterruptedException e) {
                callbackContext.error("Service binding interrupted: " + e.getMessage());
                return false;
            }
        }

        // Start binding process
        Log.d("Executor", "Starting service binding...");
        return bindServiceNow(callbackContext);
    }

    /**
     * Immediately bind to service
     */
    private boolean bindServiceNow(Callback callbackContext) {
        if (isServiceBinding) {
            return false; // Already binding
        }

        isServiceBinding = true;
        serviceConnectedLatch = new CountDownLatch(1);

        Intent intent = new Intent(context, TerminalService.class);
        
        // Start the service first
        context.startService(intent);
        
        // Then bind to it
        boolean bindResult = context.bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE);
        
        if (!bindResult) {
            Log.e("Executor", "Failed to bind to service");
            isServiceBinding = false;
            callbackContext.error("Failed to bind to service");
            return false;
        }

        // Wait for connection
        try {
            if (serviceConnectedLatch.await(10, TimeUnit.SECONDS)) {
                Log.d("Executor", "Service bound successfully");
                return isServiceBound;
            } else {
                Log.e("Executor", "Service binding timeout");
                callbackContext.error("Service binding timeout");
                isServiceBinding = false;
                return false;
            }
        } catch (InterruptedException e) {
            Log.e("Executor", "Service binding interrupted: " + e.getMessage());
            callbackContext.error("Service binding interrupted: " + e.getMessage());
            isServiceBinding = false;
            return false;
        }
    }

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder service) {
            Log.d("Executor", "Service connected");
            serviceMessenger = new Messenger(service);
            isServiceBound = true;
            isServiceBinding = false;
            if (serviceConnectedLatch != null) {
                serviceConnectedLatch.countDown();
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            Log.w("Executor", "Service disconnected");
            serviceMessenger = null;
            isServiceBound = false;
            isServiceBinding = false;
            serviceConnectedLatch = new CountDownLatch(1);
        }
    };

    private class IncomingHandler extends Handler {
        @Override
        public void handleMessage(Message msg) {
            Bundle bundle = msg.getData();
            String id = bundle.getString("id");
            String action = bundle.getString("action");
            String data = bundle.getString("data");

            if (action.equals("exec_result")) {
                com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(id);
                if (callbackContext != null) {
                    if (bundle.getBoolean("isSuccess", false)) {
                        callbackContext.success(data);
                    } else {
                        callbackContext.error(data);
                    }
                    cleanupCallback(id);
                }
            } else {
                String pid = id;
                com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(pid);

                if (callbackContext != null) {
                    switch (action) {
                        case "stdout":
                        case "stderr":
                            Payload result = new Payload(Payload.Status.OK, action + ":" + data);
                            result.setKeepCallback(true);
                            callbackContext.sendPayload(result);
                            break;
                        case "exit":
                            cleanupCallback(pid);
                            callbackContext.success("exit:" + data);
                            break;
                        case "isRunning":
                            callbackContext.success(data);
                            cleanupCallback(pid);
                            break;
                        case "listProcesses":
                            try {
                                callbackContext.success(new JSONArray(data));
                            } catch (JSONException error) {
                                callbackContext.error("Invalid process list: " + error.getMessage());
                            }
                            cleanupCallback(pid);
                            break;
                    }
                }
            }
        }
    }

    @Override
    public boolean execute(String action, JSONArray args, Callback callbackContext) throws JSONException {
        // For actions that don't need the service, handle them directly
        if (action.equals("loadLibrary")) {
            callbackContext.error("This feature is no longer supported. Loading native libraries directly from JavaScript is no longer allowed due to security reasons.");
            /*
            try {
                System.load(args.getString(0));
                callbackContext.success("Library loaded successfully.");
            } catch (Exception e) {
                callbackContext.error("Failed to load library: " + e.getMessage());
            }
            */
            return true;
        }

        if (action.equals("stopService")) {
            stopServiceNow();
            callbackContext.success("Service stopped");
            return true;
        }

        if (action.equals("moveToBackground") || action.equals("moveToForeground")) {
            TerminalService.keepRunning = action.equals("moveToForeground");
            refreshService();
            callbackContext.success("Service updated");
            return true;
        }

        if (action.equals("setBackground")) {
            setBackground(args.getBoolean(0), args.getString(1), args.getString(2), callbackContext);
            return true;
        }

        if (action.equals("watchBackground")) {
            stopListener = reason -> {
                Payload result = new Payload(Payload.Status.OK, reason);
                result.setKeepCallback(true);
                callbackContext.sendPayload(result);
            };
            TerminalService.onStop = stopListener;
            return true;
        }

        if (action.equals("spawn")) {
            try {
                JSONArray cmdArr = args.getJSONArray(0);
                String[] cmd = new String[cmdArr.length()];
                for (int i = 0; i < cmdArr.length(); i++) {
                    cmd[i] = cmdArr.getString(i);
                }

                int port;
                try (ServerSocket socket = new ServerSocket(0)) {
                    port = socket.getLocalPort();
                }

                ProcessServer server = new ProcessServer(port, cmd);
                server.startAndAwait(); // blocks until onStart() fires — server is listening before port is returned

                callbackContext.success(port);
            } catch (Exception e) {
                e.printStackTrace();
                callbackContext.error("Failed to spawn process: " + e.getMessage());
            }

            return true;
        }


        if (action.equals("listAllProcesses")) {
            try {
                callbackContext.success(ProcessUtils.getAllProcesses());
            } catch (Exception e) {
                callbackContext.error("Failed to list all processes: " + e.getMessage());
            }
            return true;
        }

        if (action.equals("killProcess")) {
            try {
                int targetPid = args.getInt(0);
                ProcessUtils.killProcess(targetPid);
                callbackContext.success("Process terminated");
            } catch (Exception e) {
                callbackContext.error("Failed to kill process: " + e.getMessage());
            }
            return true;
        }

        if (action.equals("setProotDebug")) {
            boolean enabled = args.getBoolean(0);
            ProcessManager.prootDebug = enabled;
            callbackContext.success("PRoot debug " + (enabled ? "enabled" : "disabled"));
            return true;
        }

        if (action.equals("listProcesses")) {
            if (!isServiceBound || serviceMessenger == null) {
                callbackContext.success(new org.json.JSONArray());
                return true;
            }
        }

        // For all other actions, ensure service is bound first
        if (!ensureServiceBound(callbackContext)) {
            // Error already sent by ensureServiceBound
            return false;
        }

        switch (action) {
            case "start":
                String cmdStart = args.getString(0);
                String pid = UUID.randomUUID().toString();
                callbackContextMap.put(pid, callbackContext);
                startProcess(pid, cmdStart, args.getString(1));
                return true;
            case "write":
                String pidWrite = args.getString(0);
                String input = args.getString(1);
                writeToProcess(pidWrite, input, callbackContext);
                return true;
            case "stop":
                String pidStop = args.getString(0);
                stopProcess(pidStop, callbackContext);
                return true;
            case "exec":
                String execId = UUID.randomUUID().toString();
                callbackContextMap.put(execId, callbackContext);
                exec(execId, args.getString(0), args.getString(1));
                return true;
            case "isRunning":
                String pidCheck = args.getString(0);
                callbackContextMap.put(pidCheck, callbackContext);
                isProcessRunning(pidCheck);
                return true;
            case "listProcesses":
                String requestId = UUID.randomUUID().toString();
                callbackContextMap.put(requestId, callbackContext);
                listProcesses(requestId);
                return true;
            default:
                callbackContext.error("Unknown action: " + action);
                return false;
        }
    }

    private void stopServiceNow() {
        // Something else, such as a preview, still needs the service itself.
        if (TerminalService.held && serviceMessenger != null) {
            notifyService(TerminalService.MSG_STOP_PROCESSES);
            return;
        }

        if (isServiceBound) {
            try {
                context.unbindService(serviceConnection);
                Log.d("Executor", "Service unbound");
            } catch (IllegalArgumentException ignored) {
                // already unbound
            }
            isServiceBound = false;
        }
        isServiceBinding = false;

        Intent intent = new Intent(context, TerminalService.class);
        boolean stopped = context.stopService(intent);
        Log.d("Executor", "Service stop result: " + stopped);
        
        serviceMessenger = null;
        if (serviceConnectedLatch == null) {
            serviceConnectedLatch = new CountDownLatch(1);
        }
    }

    private void startProcess(String pid, String cmd, String alpine) {
        com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(pid);
        if (callbackContext != null) {
            Payload result = new Payload(Payload.Status.OK, pid);
            result.setKeepCallback(true);
            callbackContext.sendPayload(result);
        }

        Message msg = Message.obtain(null, TerminalService.MSG_START_PROCESS);
        msg.replyTo = handlerMessenger;
        Bundle bundle = new Bundle();
        bundle.putString("id", pid);
        bundle.putString("cmd", cmd);
        bundle.putString("alpine", alpine);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
        } catch (RemoteException e) {
            Callback errorContext = getCallbackContext(pid);
            if (errorContext != null) {
                errorContext.error("Failed to start process: " + e.getMessage());
                cleanupCallback(pid);
            }
        }
    }

    private void exec(String execId, String cmd, String alpine) {
        Message msg = Message.obtain(null, TerminalService.MSG_EXEC);
        msg.replyTo = handlerMessenger;
        Bundle bundle = new Bundle();
        bundle.putString("id", execId);
        bundle.putString("cmd", cmd);
        bundle.putString("alpine", alpine);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
        } catch (RemoteException e) {
            com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(execId);
            if (callbackContext != null) {
                callbackContext.error("Failed to execute command: " + e.getMessage());
                cleanupCallback(execId);
            }
        }
    }

    private void writeToProcess(String pid, String input, Callback callbackContext) {
        Message msg = Message.obtain(null, TerminalService.MSG_WRITE_TO_PROCESS);
        Bundle bundle = new Bundle();
        bundle.putString("id", pid);
        bundle.putString("input", input);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
            callbackContext.success("Written to process");
        } catch (RemoteException e) {
            callbackContext.error("Write error: " + e.getMessage());
        }
    }

    private void stopProcess(String pid, Callback callbackContext) {
        Message msg = Message.obtain(null, TerminalService.MSG_STOP_PROCESS);
        Bundle bundle = new Bundle();
        bundle.putString("id", pid);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
            callbackContext.success("Process terminated");
        } catch (RemoteException e) {
            callbackContext.error("Stop error: " + e.getMessage());
        }
    }

    private void isProcessRunning(String pid) {
        Message msg = Message.obtain(null, TerminalService.MSG_IS_RUNNING);
        msg.replyTo = handlerMessenger;
        Bundle bundle = new Bundle();
        bundle.putString("id", pid);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
        } catch (RemoteException e) {
            com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(pid);
            if (callbackContext != null) {
                callbackContext.error("Check running error: " + e.getMessage());
                cleanupCallback(pid);
            }
        }
    }

    private void listProcesses(String requestId) {
        Message msg = Message.obtain(null, TerminalService.MSG_LIST_PROCESSES);
        msg.replyTo = handlerMessenger;
        Bundle bundle = new Bundle();
        bundle.putString("id", requestId);
        msg.setData(bundle);
        try {
            serviceMessenger.send(msg);
        } catch (RemoteException e) {
            com.foxdebug.acode.runtime.Callback callbackContext = getCallbackContext(requestId);
            if (callbackContext != null) {
                callbackContext.error("List processes error: " + e.getMessage());
                cleanupCallback(requestId);
            }
        }
    }

    @Override
    public void onReset() {
        releaseBackground();
    }

    @Override
    public void onPause(boolean multitasking) {
        if (!TerminalService.inForeground && stopListener != null) stopListener.accept("suspend");
    }

    @Override
    public void onResume(boolean multitasking) {
        // Android refuses to enter the foreground from the background, so try again now.
        refreshService();
    }

    private void releaseBackground() {
        // A new activity can take over before the old one is destroyed.
        if (TerminalService.onStop != stopListener) return;
        TerminalService.onStop = null;
        stopListener = null;
        TerminalService.held = false;
        refreshService();
    }

    private void setBackground(boolean hold, String title, String summary, Callback callbackContext) {
        TerminalService.held = hold;
        TerminalService.sessionTitle = title;
        TerminalService.sessionSummary = summary;
        try {
            if (hold && !ensureServiceBound(callbackContext)) {
                TerminalService.held = false;
                return;
            }
        } catch (IllegalStateException error) {
            // Android refuses to start a service once the app is in the background.
            TerminalService.held = false;
            isServiceBinding = false;
            callbackContext.error("Background running can only be turned on while Acode is open.");
            return;
        }
        refreshService();
        callbackContext.success();
    }

    private void refreshService() {
        notifyService(TerminalService.MSG_REFRESH);
    }

    private void notifyService(int what) {
        Messenger messenger = serviceMessenger;
        if (messenger == null) return;
        try {
            messenger.send(Message.obtain(null, what));
        } catch (RemoteException e) {
            Log.w("Executor", "Failed to notify the terminal service", e);
        }
    }

    private Callback getCallbackContext(String id) {
        return callbackContextMap.get(id);
    }

    private void cleanupCallback(String id) {
        callbackContextMap.remove(id);
    }

    @Override
    public void onDestroy() {
        releaseBackground();
        super.onDestroy();
    }
}
