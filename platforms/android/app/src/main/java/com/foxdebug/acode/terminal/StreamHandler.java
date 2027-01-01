package com.foxdebug.acode.terminal;

import java.io.*;
public class StreamHandler {

    /** A program left in the background can hold the output open, so the exit does not wait for it. */
    private static final long LAST_OUTPUT_TIMEOUT_MS = 1000;

    public interface OutputListener {
        void onLine(String line);
    }
    
    /**
     * Streams a process until it exits and returns its exit code once the last output is delivered
     */
    public static int streamUntilExit(Process process, OutputListener stdout, OutputListener stderr)
        throws InterruptedException {
        Thread output = new Thread(() -> streamOutput(process.getInputStream(), stdout));
        Thread errors = new Thread(() -> streamOutput(process.getErrorStream(), stderr));
        output.start();
        errors.start();
        int exitCode = process.waitFor();
        output.join(LAST_OUTPUT_TIMEOUT_MS);
        errors.join(LAST_OUTPUT_TIMEOUT_MS);
        return exitCode;
    }

    /**
     * Streams output from an InputStream to a listener
     */
    public static void streamOutput(InputStream inputStream, OutputListener listener) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(inputStream))) {
            String line;
            while ((line = reader.readLine()) != null) {
                listener.onLine(line);
            }
        } catch (IOException ignored) {
        }
    }
    
    /**
     * Writes input to an OutputStream
     */
    public static void writeToStream(OutputStream outputStream, String input) throws IOException {
        outputStream.write((input + "\n").getBytes());
        outputStream.flush();
    }
}