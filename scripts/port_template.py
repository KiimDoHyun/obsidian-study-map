"""공부 볼트의 지도 페이지(template.html)를 플러그인용 코드로 옮긴다.

사용: python3 scripts/port_template.py [template.html 경로]
기본 경로: ../car-claims-study-archive/도구/그래프/template.html

만드는 것:
- src/map.generated.js  : export function mountMap(root, DATA, hooks) — 지도 스크립트 그대로, 환경만 바꿈
- src/map.generated.css : 지도 스타일을 .sm-root 안으로 가둔 것(밝은 · 어두운 색은 옵시디언 테마를 따름)
- src/map.skeleton.html : 머리 · 지도 칸 HTML

지도의 모양 · 동작은 볼트의 기준서(도구/그래프/기준.md)와 template.html이 기준이다.
여기서는 고치지 않고, 바뀌면 이 스크립트를 다시 돌린다. 바꾸는 것은 아래 REPLACE 표에 있는 것뿐이다.
"""
import re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / "car-claims-study-archive/도구/그래프/template.html"
tpl = SRC.read_text(encoding="utf-8")

# ---------- 스크립트 ----------
js = tpl[tpl.rindex("<script>") + len("<script>"): tpl.rindex("</script>")]
# 옵시디언 하단 막대 여백(브라우저용)은 플러그인에서는 필요 없음
js = re.sub(r"/\* 옵시디언 모바일\(HTML Reader\).*?\}\)\(\);\n", "", js, flags=re.S)

REPLACE = [
    # 블록 → 함수, $는 이 보기 안에서만 찾기
    ("\n{\nconst $=id=>document.getElementById(id);", "\nexport function mountMap(root,DATA,hooks){\nconst $=id=>root.querySelector('#'+id);"),
    # 색 변수 읽기: 이 보기 안에서
    ("document.body.appendChild(p)", "root.appendChild(p)"),
    # 주소(#키) 대신 플러그인에 알림
    ("if(push&&location.hash.slice(1)!==o.key){try{history.pushState(null,'','#'+o.key)}catch(e){}}", "if(hooks&&hooks.onFocus)hooks.onFocus(o.key);"),
    ("addEventListener('popstate',()=>fly(NODES.get(location.hash.slice(1))||ROOT,false));\n", ""),
    # 창 크기 대신 보기 크기
    ("addEventListener('resize',()=>{size();if(focus)sel.call(zoom.transform,viewFor(focus))});",
     "const smRO=new ResizeObserver(()=>{size();if(ROOT&&focus)sel.call(zoom.transform,viewFor(focus))});smRO.observe(root);root.smCleanup=()=>smRO.disconnect();"),
    # 테마: 옵시디언은 body의 theme-dark / theme-light
    ("new MutationObserver(()=>{readColors();redraw()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});",
     "const smMO=new MutationObserver(()=>{readColors();redraw()});smMO.observe(document.body,{attributes:true,attributeFilter:['class']});const smCl0=root.smCleanup;root.smCleanup=()=>{smCl0&&smCl0();smMO.disconnect()};"),
    # 데이터: 플러그인이 넘김
    ("const start=NODES.get(location.hash.slice(1));", "const start=NODES.get((hooks&&hooks.startKey)||'');"),
]
for a, b in REPLACE:
    if js.count(a) != 1:
        raise SystemExit(f"template.html이 바뀌어 옮길 수 없음(찾는 글 {js.count(a)}번): {a[:70]}")
    js = js.replace(a, b)
if "window.studyMap" not in js:
    raise SystemExit("template.html이 바뀌어 검토용 손잡이를 찾을 수 없음")
js = js.replace("window.studyMap", "root.studyMap")
m = re.search(r" const inl=document\.getElementById\('graph-data'\);\n if\(inl\)D=JSON\.parse\(inl\.textContent\);else\{.*?\n  D=JSON\.parse\(new TextDecoder\(\)\.decode\(await new Blob\(ch\)\.arrayBuffer\(\)\)\)\}\n", js, re.S)
if not m:
    raise SystemExit("template.html이 바뀌어 데이터 읽는 곳을 찾을 수 없음")
js = js[: m.start()] + " D=DATA;\n" + js[m.end():]
for bad in ("location.", "history.", "getElementById"):
    if bad in js:
        raise SystemExit(f"옮긴 스크립트에 브라우저 전용 코드가 남음: {bad}")
js = "// 자동 생성: scripts/port_template.py (원본: 볼트 도구/그래프/template.html). 직접 고치지 않는다.\nimport * as d3 from 'd3';\n" + js.strip() + "\n"
(HERE / "src/map.generated.js").write_text(js, encoding="utf-8")

# ---------- HTML(머리 · 지도 칸) ----------
body = tpl[tpl.index("<header id=\"top\">"): tpl.index("<style>", tpl.index("<header id=\"top\">"))].strip()
(HERE / "src/map.skeleton.html").write_text(body + "\n", encoding="utf-8")

# ---------- 스타일 ----------
css = "\n".join(re.findall(r"<style>(.*?)</style>", tpl, re.S))
root = re.search(r":root\{color-scheme:light dark;(.*?)\}", css).group(1)
light, dark = [], []
for k, a, b in re.findall(r"(--[\w-]+):light-dark\((#[0-9a-fA-F]{6}),(#[0-9a-fA-F]{6})\)", root):
    light.append(f"{k}:{a}")
    dark.append(f"{k}:{b}")
css = css.replace(re.search(r":root\{color-scheme:light dark;.*?\}", css).group(0), "")
css = re.sub(r":root\[data-theme=light\]\{[^}]*\}:root\[data-theme=dark\]\{[^}]*\}", "", css)
css = re.sub(r"html,body\{[^}]*\}", "", css)
css = re.sub(r"\nbody\{[^}]*\}", "", css)


def scope(sel):
    out = []
    for s in sel.split(","):
        s = s.strip()
        if not s:
            continue
        out.append(".sm-root " + s if s != "*" else ".sm-root *")
    return ",".join(out)


def walk(text):
    res, i = [], 0
    while i < len(text):
        j = text.find("{", i)
        if j < 0:
            break
        sel = text[i:j].strip()
        if sel.startswith("@media"):
            depth, k = 1, j + 1
            while depth:
                depth += {"{": 1, "}": -1}.get(text[k], 0)
                k += 1
            res.append(sel + "{" + walk(text[j + 1: k - 1]) + "}")
            i = k
            continue
        k = text.index("}", j)
        res.append(scope(sel) + text[j: k + 1])
        i = k + 1
    return "\n".join(res)


out = "/* 자동 생성: scripts/port_template.py (원본: 볼트 도구/그래프/template.html) */\n"
out += ".sm-root{" + ";".join(light) + ";color-scheme:light}\n.theme-dark .sm-root{" + ";".join(dark) + ";color-scheme:dark}\n"
out += walk(css) + "\n"
(HERE / "src/map.generated.css").write_text(out, encoding="utf-8")
print("옮김:", SRC, "→ src/map.generated.js", len(js), "· css", len(out), "· html", len(body))
