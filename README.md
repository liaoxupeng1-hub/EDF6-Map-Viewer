# EDF6 Universal Map XYZ Viewer v5.2

[Nexus Mods #370](https://www.nexusmods.com/earthdefenseforce6/mods/370) · [中文使用说明](./EDF6_Map_Viewer_v5.2_使用说明.md) · [English](#english) · [MITNC-1.0](./LICENSE)

在《地球防卫军6》的三维地图上查看和编辑关卡点位，预演步兵与载具路线。工具直接读取本机的关卡和地图数据，界面支持简体中文、英语和日语。

## 快速开始

1. 点击 GitHub 的 **Code → Download ZIP** 并解压。用桌面版 Chrome 或 Edge 打开 `EDF6_Map_Viewer_v5.2.html`。图形界面无须安装 Node.js 或启动服务器。
2. 在 **地图 → 关卡速载** 中选择游戏根目录，即包含 `Root.cpk` 的文件夹。允许读取后，搜索关卡编号，例如 `M002`。注意区分原版与模组条目。
3. 选中关卡并打开，工具会尝试匹配脚本、RMPA 点位、地形、建筑、碰撞和导航数据。也可以手动导入本地文件。
4. 在 **点位** 或 **路径** 中编辑。关闭页面前，去 **导出** 下载新的 RMPA。保留原件，确认游戏内表现后再用于正式关卡。

### 用 v5.2 检查一个车队的路线

打开带有 AC 脚本的关卡，在 **路径 → 关卡单位路线** 中选择一辆车，点击 **检查全部**。单击结果行，把路线、车型和脚本速度带入预演。用 **定位风险** 查看急弯、弹坑或建筑残骸附近的风险点。地图标记切到 **仅路径** 可以减少遮挡。

检查结果只描述当前地图状态下的静态风险。调整节点、速度或建筑倒塌状态后请重新检查。车队追赶、实时碰撞和任务事件仍需进游戏验证。

## English

Inspect a mission in 3D, edit spawn points and routes, and preview how infantry or vehicles might move through the map. The viewer runs locally and offers Chinese, English and Japanese UI options.

1. Choose **Code → Download ZIP**, extract it, and open `EDF6_Map_Viewer_v5.2.html` in desktop Chrome or Edge. The viewer needs no build step, web server or Node.js installation.
2. Select the EDF6 installation folder containing `Root.cpk` and grant read access. Search for a mission such as `M002`. Check whether you selected the base game or a mod.
3. Open the mission to match its script and point data with local map resources. You can also import files manually.
4. Edit points or routes, then export a **new RMPA file** before closing the tab. Keep your original file and test changes in the game.

**New in v5.2** — With an AC script loaded, select a unit and check all its named routes together. Select a result to preview the route at its scripted speed. Switch to the route-only view to inspect sharp turns, craters or debris. Run the checks again after changing the path or building state. A clear preview cannot guarantee that a convoy will complete the route in game.

## Command line / 命令行

Keep `edf6-plan-v5.2.cjs` beside the matching HTML file. Use Node.js 18+ and a trusted copy of both files. The CLI runs the editor code embedded in the HTML. No npm packages are required.

命令行工具会执行同目录 HTML 中的编辑器代码，请配套使用可信版本。以下命令在仓库根目录运行，将示例路径换成自己的文件。输出文件必须是新文件。

~~~sh
node edf6-plan-v5.2.cjs --help
node edf6-plan-v5.2.cjs context path/to/MISSION.RMPA --out context.json
node edf6-plan-v5.2.cjs preview path/to/MISSION.RMPA plan.json --out preview.json
node edf6-plan-v5.2.cjs apply path/to/MISSION.RMPA plan.json --out edited.RMPA
~~~

Use the same input throughout. Create an `edf6-plan/1` plan with the `base` value from `context.json`. Review the preview before applying. Add `--game-dir "path/to/EDF6"` to use local archives.

三步使用同一份 RMPA。将上下文的 `base` 复制到 `edf6-plan/1` 方案中，预览确认后再应用。需要自动匹配资源时，为各步添加 `--game-dir "游戏根目录"`。

Archive matching depends on the layout of your local CPK files. If your game build differs, use manual import. The viewer includes directory metadata for supported archives. It reads map and mission data from your installation.

自动匹配依赖本机 CPK 的数据布局。如果游戏版本不同导致匹配失败，请使用手动导入。工具内置支持版本的目录与校验信息，地图和关卡内容从本机读取。

## Source and tests / 源码与测试

The HTML contains the UI, styles, translations and editor logic. Edit it directly. The CLI uses the same editor. Run the included tests with a synthetic mission and no game files:

HTML 内含界面、样式、翻译与编辑器逻辑，可直接修改。以下测试使用临时生成的点位数据，检查脚本解析、预览、修改、回读和防覆盖，无须游戏文件。

~~~sh
node --test test/smoke.cjs
~~~

## License / 许可

Original work is distributed under [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE). Game assets and mission files are not included. Supply your own local files.

本项目原创内容采用 [MIT + NO CLAUDE（MITNC-1.0）](./LICENSE) 许可。仓库不含游戏资源或关卡文件，请使用自己的本地文件。
