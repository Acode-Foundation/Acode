package com.foxdebug.acode.ftp

import org.apache.commons.net.ftp.FTPClient
import java.net.Socket

internal class PlainFtpClient : FTPClient() {
    override fun _openDataConnection_(command: String?, arg: String?): Socket? =
        DataConnection.open(this) { super._openDataConnection_(command, arg) }
}
