async function benchmarkWorkload({ measure, command, phase, report, app }) {
	const cold = phase === "cold";
	const time = (label, script) => measure(label, () => command(script, 600000));
	const write = (file, content) =>
		`printf '%b\\n' '${content.replaceAll("\n", "\\n").replaceAll("'", "'\\''")}' > ${file}`;
	if (app === "go") {
		await command(write("main.go", goProgram(cold ? 6 : 12)));
		await time("build", "go build -o server main.go");
		await time("http", `test "$(./server)" = "result:${cold ? 42 : 84}"`);
		return;
	}
	if (app === "dart") {
		if (cold) {
			await time("sdk", dartSetup());
			await command("mkdir -p helper/lib");
			await command(write("helper/pubspec.yaml", "name: helper\nenvironment:\n  sdk: ^3.0.0"));
			await command(write("helper/lib/math.dart", "int answer(int n) => n * 7;"));
			await command(
				write(
					"pubspec.yaml",
					"name: benchmark\nenvironment:\n  sdk: ^3.0.0\ndependencies:\n  helper:\n    path: helper",
				),
			);
			await command(write("main.dart", dartProgram()));
		}
		await time("dependencies", "dart pub get --offline");
		await time("http", `test "$(dart main.dart ${cold ? 6 : 12})" = "result:${cold ? 42 : 84}"`);
		return;
	}

	const port = 22000 + Math.floor(Math.random() * 18000);
	const url = `http://127.0.0.1:${port}`;
	const react = app === "react";
	const entry = react ? "main.jsx" : "main.ts";
	const deps = {
		vite: { vite: "8.3.8" },
		react: { vite: "8.3.8", react: "19.2.4", "react-dom": "19.2.4", "@vitejs/plugin-react": "6.0.0" },
		express: { express: "5.3.0", ws: "8.18.3" },
		next: { next: "16.5.1", react: "19.3.1", "react-dom": "19.3.1" },
	};
	const scripts = app === "next" ? { dev: "next dev" } : { dev: "vite", build: "vite build" };
	if (cold)
		await command(
			write(
				"package.json",
				JSON.stringify({ private: true, type: "module", dependencies: deps[app], scripts }),
			),
		);
	if (report.runtime === "web" && app === "next") {
		await command('test "$(node -p process.arch)" = arm64');
		report.engine = "alpine";
	}
	await time("install", `npm ${cold ? "install" : "ci --offline"} --no-fund --no-audit`);
	if (app === "express") {
		await command(write("server.cjs", expressProgram(port)));
		await command(write("socket.mjs", socketProbe(port)));
		await serve("node server.cjs", "/answer/6", '"result":42', "node socket.mjs");
	} else if (app === "next") {
		await command("mkdir -p app/answer");
		await command(
			write(
				"app/layout.jsx",
				"export default function Layout({children}){return <html><body>{children}</body></html>}",
			),
		);
		await command(write("app/page.jsx", 'export default function Page(){return <p>{"answer-"+(7*6)}</p>}'));
		await command(write("app/answer/route.js", "export function GET(){return Response.json({result:7*6})}"));
		// Independent, explicit test cases. One engine failing must not hide the other.
		for (const engine of ["turbopack", "webpack"]) {
			try {
				await serve(
					`npm run dev -- --${engine} -H 127.0.0.1 -p ${port}`,
					"/", "answer-42", `curl -fsS -m 240 ${url}/answer | grep -Fq '"result":42'`, engine,
				);
			} catch (error) {
				report.failures ??= {};
				report.failures[phase + "-" + engine] = String(error).slice(-3000);
			}
		}
	} else {
		await command(write("answer.js", "export const answer = n => n * 7;"));
		const content = 'import {answer} from "./answer.js";' + (react
			? 'import {useState} from "react"; import {createRoot} from "react-dom/client"; function View(){const [n]=useState(6); return <p>entry-test-{answer(n)}</p>} createRoot(document.querySelector("#root")).render(<View/>);'
			: 'const n: number = answer(6); console.log("entry-test-", n);');
		if (react)
			await command(
				write(
					"vite.config.js",
					'import react from "@vitejs/plugin-react"; export default {plugins:[react()]};',
				),
			);
		await command(
			write("index.html", `<div id="root"></div><script type="module" src="/${entry}"></script>`),
		);
		await command(write(entry, content));
		await command(write("refresh.mjs", refreshProbe(url, entry)));
		const watch = report.polling ? "CHOKIDAR_USEPOLLING=1 " : "";
		await serve(
			`${watch}npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
			`/${entry}`,
			"entry-test-",
			"node refresh.mjs",
		);
		await time(
			"build",
			"npm run build && grep -q 'assets/' dist/index.html && grep -q 'updated-test-' dist/assets/*.js",
		);
	}

	async function serve(start, path, marker, verify, engine) {
		await command(`: > response; ${start} > server.log 2>&1 & server=$!`);
		try {
			await time(
				engine || "serve",
				`for n in $(seq 1 300); do kill -0 $server 2>/dev/null || break; curl -fs -m 240 ${url}${path} -o response && break; sleep 0.2; done; grep -Fq '${marker}' response || { tail -c 2400 server.log; false; }`,
			);
			await time(app === "next" ? engine + "Route" : app === "express" ? "socket" : "refresh", verify);
		} finally {
			await command("kill -TERM -- -$server 2>/dev/null || true; wait $server 2>/dev/null || true", 15000);
		}
	}
}

function expressProgram(port) {
	return `const app = require("express")();
app.use((req,res,next)=>{ res.locals.coefficient=7; next(); });
app.get("/answer/:n",(req,res)=>res.json({result:Number(req.params.n)*res.locals.coefficient}));
const server=app.listen(${port},"127.0.0.1");
new (require("ws").WebSocketServer)({server}).on("connection",socket=>{
  socket.on("message",value=>socket.send(String(Number(value)*7)));
});`;
}

function socketProbe(port) {
	return `const ws=new WebSocket("ws://127.0.0.1:${port}");
setTimeout(()=>process.exit(1),15000);
ws.onopen=()=>ws.send("6");
ws.onmessage=event=>process.exit(event.data==="42"?0:1);`;
}

function refreshProbe(url, entry) {
	return `import fs from "node:fs";
const client=await (await fetch("${url}/@vite/client")).text();
const token=client.match(/wsToken *= *"([^"]+)"/)?.[1];
const ws=new WebSocket("${url.replace("http:", "ws:")}/?token="+token,"vite-hmr");
setTimeout(()=>process.exit(1),30000);
ws.onmessage=async event=>{
  const {type}=JSON.parse(event.data);
  if(type==="connected"){
    const file="${entry}";
    fs.writeFileSync(file,fs.readFileSync(file,"utf8").replace("entry-test-","updated-test-"));
  }
  if(type==="update"||type==="full-reload"){
    const module=await (await fetch("${url}/${entry}")).text();
    process.exit(module.includes("updated-test-")?0:1);
  }
};`;
}

function goProgram(value) {
	return `package main
import ("fmt"; "io"; "net/http"; "net/http/httptest")
func main(){
  server:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){fmt.Fprint(w,${value}*7)}))
  defer server.Close()
  response,err:=http.Get(server.URL)
  if err!=nil{panic(err)}
  defer response.Body.Close()
  body,err:=io.ReadAll(response.Body)
  if err!=nil||response.StatusCode!=200{panic("bad response")}
  fmt.Print("result:",string(body))
}`;
}

function dartSetup() {
	return [
		"curl -fsSLo dart.zip https://storage.googleapis.com/dart-archive/channels/stable/release/3.14.3/sdk/dartsdk-linux-arm64-release.zip",
		"echo 'd461797668f5445d28ef31f2d500ad851498ddef75a180cb3deca5e7a2df6e9a  dart.zip' | sha256sum -c -",
		"unzip -q dart.zip",
		"curl -fsSLo libc.deb https://deb.debian.org/debian/pool/main/g/glibc/libc6_2.41-12+deb13u5_arm64.deb",
		"echo '0966fc3da1a26cc57647c68b5736f791b6e7eb498173a7993f63b6c89b4ed4f5  libc.deb' | sha256sum -c -",
		"ar p libc.deb data.tar.xz | tar -xJ ./usr/lib/aarch64-linux-gnu",
		"lib=$PWD/usr/lib/aarch64-linux-gnu",
		'for exe in dart dartvm dartcliruntime dartaotruntime; do patchelf --set-interpreter "$lib/ld-linux-aarch64.so.1" --set-rpath "$lib" "dart-sdk/bin/$exe" || break; done',
		"export PATH=$PWD/dart-sdk/bin:$PATH",
		"dart --version",
	].join(" && ");
}

function dartProgram() {
	return `import 'package:helper/math.dart';
import 'dart:convert';
import 'dart:io';
Future<void> main(List<String> args) async {
  final server=await HttpServer.bind(InternetAddress.loopbackIPv4,0);
  final client=HttpClient();
  try {
    server.listen((req){
      req.response.write(answer(int.parse(req.uri.queryParameters['n']!)));
      req.response.close();
    });
    final request=await client.get('127.0.0.1',server.port,'/answer?n=\${args.first}');
    final response=await request.close();
    if(response.statusCode!=200) throw StateError('bad response');
    print('result:\${await utf8.decoder.bind(response).join()}');
  } finally {
    client.close(force:true);
    await server.close(force:true);
  }
}`;
}
