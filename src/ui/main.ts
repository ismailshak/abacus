import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { markNative } from "./lib/native.ts";

markNative();

const target = document.getElementById("app");
if (!target) throw new Error("#app not found");

export default mount(App, { target });
