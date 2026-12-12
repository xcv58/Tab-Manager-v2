document.addEventListener('DOMContentLoaded', () => {
  const body = document.body
  const site = window.TabManagerSite
  if (!site) return

  const screenshotThemeButtons = {
    light: document.getElementById('screenshot-btn-light'),
    dark: document.getElementById('screenshot-btn-dark'),
  }
  const screenshotThemeAnnouncement = document.getElementById(
    'screenshot-theme-announcement',
  )
  const screenshotVariantFrames = Array.from(
    document.querySelectorAll('.screenshot-variant'),
  )
  const disclosureVideos = Array.from(
    document.querySelectorAll('.scale-demo-disclosure'),
  )
  const fallbackLanguage = 'en'
  const localizedAnnouncements = {
    en: {
      screenshotTheme: {
        light: 'Light screenshots selected',
        dark: 'Dark screenshots selected',
      },
    },
    'zh-Hans': {
      screenshotTheme: {
        light: '已选择浅色截图',
        dark: '已选择深色截图',
      },
    },
    'zh-Hant': {
      screenshotTheme: {
        light: '已選擇淺色截圖',
        dark: '已選擇深色截圖',
      },
    },
  }
  const localizedCopy = {
    'zh-Hans': {
      'Safari for macOS': 'Safari macOS 版',
      'Get Tab Manager v2 for Safari on the Mac App Store':
        '从 Mac App Store 获取 Safari 版 Tab Manager v2',
      'See permission names': '查看权限名称',
      'Find any tab across all your windows. Organize related pages, close duplicates, and copy or share your tabs with Tab Manager v2.':
        '跨窗口查找标签页，整理相关页面，关闭重复项，复制或分享标签页。',
      'Open command palette screenshot': '打开命令面板截图',
      'Contextual command palette': '按上下文显示命令的面板',
      'Command palette screenshot in light theme': '浅色主题下的命令面板截图',
      'Command palette screenshot in dark theme': '深色主题下的命令面板截图',
      'Type what you want to do.': '输入你想做的事。',
      'Tab Manager v2 - See every tab across every window.':
        'Tab Manager v2 - 一次看清所有窗口里的标签页。',
      'tab manager, browser extension, chrome extension, firefox add-on, edge extension, tab groups, duplicate tabs, keyboard shortcuts':
        '标签页管理器, 浏览器扩展, Chrome 扩展, Firefox 附加组件, Edge 扩展, 标签页组, 重复标签页, 快捷键',
      'Skip to main content': '跳到主要内容',
      Language: '语言',
      'Choose language': '选择语言',
      'Main navigation': '主导航',
      'Try demo': '试用演示',
      'Try the interactive demo': '试用交互演示',
      'No installation needed. Explore with sample tabs.':
        '无需安装。使用示例标签页体验功能。',
      Privacy: '隐私',
      Support: '支持',
      'Theme Toggle': '主题切换',
      'System Theme': '跟随系统主题',
      'Light Theme': '浅色主题',
      'Dark Theme': '深色主题',
      'Match System': '跟随系统',
      'Light Mode': '浅色模式',
      'Dark Mode': '深色模式',
      'Too many tabs, handled.': '标签页再多，也能理清。',
      'See every tab across every window in one searchable workspace.':
        '在一个可搜索的工作区里查看所有窗口中的标签页。',
      'Free and open source. Your tab data stays in your browser.':
        '免费开源。标签页数据留在你的浏览器中。',
      'Get Tab Manager v2 for Chrome': '获取 Chrome 版 Tab Manager v2',
      'Get Tab Manager v2 for Firefox': '获取 Firefox 版 Tab Manager v2',
      'Get Tab Manager v2 for Edge': '获取 Edge 版 Tab Manager v2',
      'Open Tab Manager v2 overview screenshot': '打开 Tab Manager v2 总览截图',
      'Cross-window overview': '跨窗口总览',
      'Overview screenshot in light theme with grouped tabs across multiple windows':
        '浅色主题下跨多个窗口显示标签页组的总览截图',
      'Overview screenshot in dark theme with grouped tabs across multiple windows':
        '深色主题下跨多个窗口显示标签页组的总览截图',
      'Watch the intro': '观看介绍视频',
      'Video unavailable. Try again or': '视频无法播放。请重试或',
      'open the MP4 directly.': '直接打开 MP4 文件。',
      'Tab Manager v2 introduction': 'Tab Manager v2 介绍视频',
      English: '英语',
      Play: '播放',
      Pause: '暂停',
      Mute: '静音',
      Unmute: '开启声音',
      'Previous screenshot': '上一张截图',
      'Next screenshot': '下一张截图',
      Overview: '总览',
      Groups: '分组',
      Search: '搜索',
      Duplicates: '重复项',
      Shortcuts: '快捷键',
      Focus: '聚焦',
      Settings: '设置',
      Commands: '命令',
      Screenshots: '截图',
      'Screenshot Theme Toggle': '截图主题切换',
      Light: '浅色',
      Dark: '深色',
      'Show light screenshots': '显示浅色截图',
      'Show dark screenshots': '显示深色截图',
      'Open tab group editing screenshot': '打开标签页组编辑截图',
      'Edit your browser’s tab groups': '编辑浏览器标签页组',
      'Tab group editing screenshot in light theme':
        '浅色主题下的标签页组编辑截图',
      'Tab group editing screenshot in dark theme':
        '深色主题下的标签页组编辑截图',
      'Edit your browser’s tab groups where supported by the browser.':
        '在浏览器支持时，直接编辑浏览器标签页组。',
      'Open search with tab groups screenshot': '打开标签页组搜索截图',
      'Search across windows and groups': '跨窗口和标签页组搜索',
      'Search across grouped tabs in light theme':
        '浅色主题下跨已分组标签页搜索的截图',
      'Search across grouped tabs in dark theme':
        '深色主题下跨已分组标签页搜索的截图',
      'Search across windows and grouped tabs from one place.':
        '从一个地方搜索多个窗口和已分组的标签页。',
      'Open duplicate cleanup screenshot': '打开重复标签页清理截图',
      'Duplicate cleanup': '重复标签页清理',
      'Duplicate tab cleanup screenshot in light theme':
        '浅色主题下的重复标签页清理截图',
      'Duplicate tab cleanup screenshot in dark theme':
        '深色主题下的重复标签页清理截图',
      'Spot duplicate tabs fast and close them in bulk.':
        '快速找出重复标签页，并批量关闭。',
      'Open keyboard shortcuts screenshot': '打开快捷键截图',
      'Keyboard shortcuts': '快捷键',
      'Keyboard shortcuts screenshot in light theme': '浅色主题下的快捷键截图',
      'Keyboard shortcuts screenshot in dark theme': '深色主题下的快捷键截图',
      'Learn the shortcut map without leaving the interface.':
        '不用离开界面，就能查看快捷键说明。',
      'Open grouped tabs support screenshot': '打开标签页组聚焦截图',
      'Focused group view': '聚焦标签页组视图',
      'Grouped tabs support screenshot in light theme':
        '浅色主题下的标签页组聚焦截图',
      'Grouped tabs support screenshot in dark theme':
        '深色主题下的标签页组聚焦截图',
      'Stay oriented inside large tab groups where supported by the browser.':
        '在浏览器支持时，即使浏览器标签页组很大，也能保持清楚。',
      'Open settings screenshot': '打开设置截图',
      'Customize the view': '自定义视图',
      'Settings screenshot in light theme': '浅色主题下的设置截图',
      'Settings screenshot in dark theme': '深色主题下的设置截图',
      'Adjust the view to match your workflow.': '按照你的使用习惯调整视图。',
      'Watch the scale demo': '观看大规模标签页演示',
      'Watch the integration test video': '观看集成测试视频',
      Performance: '性能',
      '1,000+ tabs, one clear view.': '1,000 多个标签页，一目了然。',
      'Your browser does not support embedded videos. You can download the scale demo video directly instead.':
        '你的浏览器不支持嵌入式视频。你可以改为直接下载规模演示视频。',
      'Recorded with 1,024 local sample tabs and unloaded background pages. This demonstrates Tab Manager’s interface, not website loading speed.':
        '使用 1,024 个本地示例标签页录制，后台页面已卸载。此视频展示 Tab Manager 的界面，而非网站加载速度。',
      Testing: '测试',
      'Every change, tested end to end.': '每次改动，都经过端到端测试。',
      'Watch automated checks of search, grouping, cleanup, shortcuts, and settings, played at 10× speed.':
        '以 10 倍速观看搜索、分组、清理、快捷键和设置的自动检查。',
      'Your browser does not support embedded videos. You can download the integration test video directly instead.':
        '你的浏览器不支持嵌入式视频。你可以改为直接下载集成测试视频。',
      'Why People Switch': '为什么会换用它',
      'Stop hunting through tabs one window at a time.':
        '别再一个窗口一个窗口找标签页。',
      'When your browser turns into a working set, the hard part is no longer opening tabs. It is finding, comparing, and cleaning them up quickly.':
        '当浏览器变成你的工作台，难的已经不是打开标签页，而是快速找到、比较和整理它们。',
      'The Old Way': '旧方式',
      'Browser tab bars and switching windows': '浏览器标签栏和来回切换窗口',
      'Manual Scanning': '手动查找',
      'Scan tiny favicons and truncated titles across multiple windows just to find one tab.':
        '为了找一个标签页，只能在多个窗口里扫视小小的网站图标和被截断的标题。',
      'One at a Time': '一个一个处理',
      'Move, close, or regroup tabs individually with no fast way to act on a set.':
        '移动、关闭或重新分组都得逐个操作，无法快速处理一整组相关标签页。',
      'Duplicates Pile Up': '重复标签页越积越多',
      'Duplicate tabs stay scattered across windows until you notice them manually.':
        '重复标签页散落在各个窗口里，除非你手动发现它们。',
      'Window Hopping': '来回切换窗口',
      'Jump between windows just to understand what is open and where it lives.':
        '想弄清楚打开了什么、在哪里，只能在窗口之间跳来跳去。',
      'The Better Way': '更好的方式',
      'One searchable workspace': '一个可搜索的工作区',
      'Find Tabs Fast': '快速找标签页',
      'Search every open tab by title or URL from one place.':
        '在一个地方按标题或网址搜索所有打开的标签页。',
      'Act on Matches at Once': '一次处理所有匹配项',
      'Select related tabs and move, group, or close them together.':
        '选中相关标签页，一起移动、分组或关闭。',
      'Clear Clutter Quickly': '快速清理杂乱',
      'Spot duplicate tabs and clean them up before they pile up.':
        '在重复标签页越积越多前，先找出来并清理掉。',
      'See the Whole Session': '看清整个会话',
      'Keep windows and your browser’s tab groups in a single focused view where supported by the browser.':
        '把窗口和浏览器标签页组集中在一个清晰视图中；是否支持取决于浏览器。',
      'Common Workflows': '常用场景',
      'The jobs people open it for.': '大家打开它，通常就是为了这些事。',
      'Find the page you need, tidy up extra tabs, or organize a busy browser.':
        '找到需要的页面，清理多余标签页，让浏览器更有条理。',
      'Find any tab quickly': '快速找到标签页',
      'Search across all your windows by page title or website address.':
        '按页面标题或网址搜索所有窗口中的标签页。',
      'Organize tabs together': '一起整理标签页',
      'Move several tabs between windows, or keep related pages in named, colored groups. Drag to arrange them or right-click for more actions.':
        '在窗口之间移动多个标签页，或用名称和颜色分组整理相关页面。拖动调整顺序，右键查看更多操作。',
      'Clean up duplicates': '清理重复标签页',
      'Find repeated tabs and close the extras to make your browser easier to manage.':
        '找出重复标签页并关闭多余的页面，让浏览器更好管理。',
      'Copy and share tabs': '复制和分享标签页',
      'Copy page titles and links, or download a list for later. Expand long titles and addresses to read and copy the full text.':
        '复制页面标题和链接，或下载列表供以后使用。展开长标题和网址，阅读和复制完整内容。',
      'Find an action quickly': '快速找到操作',
      'Select a few tabs, then type to find actions to move, copy, or save them together. Use shortcuts to keep your hands on the keyboard.':
        '选中多个标签页，输入文字即可找到移动、复制或保存它们的操作。使用快捷键，全程无需离开键盘。',
      'Make it comfortable': '调成你喜欢的样子',
      'Adjust colors, text size, and layout. Search settings and see previews as you make changes.':
        '调整颜色、文字大小和布局。搜索设置，修改时即可查看预览。',
      'Before You Install': '安装前常见问题',
      'Common questions before you add it.': '添加扩展前，先看这些常见问题。',
      'Does it work with Safari?': '支持 Safari 吗？',
      'Where are my settings stored?': '我的设置存在哪里？',
      'Settings are stored in browser sync storage when the browser supports it. If sync storage is unavailable, the extension falls back to local storage so everything still works.':
        '浏览器支持同步存储时，设置会保存在浏览器同步存储中。如果同步存储不可用，扩展会回退到本地存储，功能照常可用。',
      'What permissions does the extension need?': '扩展需要哪些权限？',
      'Does it work with browser tab groups?': '它支持浏览器标签页组吗？',
      'Yes, where supported by the browser. Tab Manager v2 lets you manage your browser’s tab groups directly without leaving the extension.':
        '支持，前提是浏览器本身支持。Tab Manager v2 让你不用离开扩展，就能直接管理浏览器标签页组。',
      'Can I rename windows?': '我可以重命名窗口吗？',
      'Yes, on supported browsers. Use the window menu or Option/Alt-click the title to edit its label in Tab Manager v2. Labels clear when the browser restarts.':
        '可以，前提是浏览器支持。使用窗口菜单，或按住 Option/Alt 键点击窗口标题，即可在 Tab Manager v2 中编辑窗口标签。浏览器重启后会清除这些标签。',
      Issues: '问题反馈',
      'Privacy Policy': '隐私政策',
      'Back to Top': '返回顶部',
    },
    'zh-Hant': {
      'Safari for macOS': 'Safari macOS 版',
      'Get Tab Manager v2 for Safari on the Mac App Store':
        '從 Mac App Store 取得 Safari 版 Tab Manager v2',
      'Find any tab across all your windows. Organize related pages, close duplicates, and copy or share your tabs with Tab Manager v2.':
        '跨視窗尋找分頁，整理相關頁面，關閉重複項，複製或分享分頁。',
      'Open command palette screenshot': '開啟指令面板截圖',
      'Contextual command palette': '依情境顯示指令的面板',
      'Command palette screenshot in light theme': '淺色主題下的指令面板截圖',
      'Command palette screenshot in dark theme': '深色主題下的指令面板截圖',
      'Type what you want to do.': '輸入你想做的事。',
      'Tab Manager v2 - See every tab across every window.':
        'Tab Manager v2 - 一次看清所有視窗裡的分頁。',
      'tab manager, browser extension, chrome extension, firefox add-on, edge extension, tab groups, duplicate tabs, keyboard shortcuts':
        '分頁管理器, 瀏覽器擴充功能, Chrome 擴充功能, Firefox 附加元件, Edge 擴充功能, 分頁群組, 重複分頁, 快速鍵',
      'Skip to main content': '跳到主要內容',
      Language: '語言',
      'Choose language': '選擇語言',
      'Main navigation': '主導覽',
      'Try demo': '試用示範',
      'Try the interactive demo': '試用互動示範',
      'No installation needed. Explore with sample tabs.':
        '無需安裝。使用範例分頁體驗功能。',
      Privacy: '隱私',
      Support: '支援',
      'Theme Toggle': '主題切換',
      'System Theme': '跟隨系統主題',
      'Light Theme': '淺色主題',
      'Dark Theme': '深色主題',
      'Match System': '跟隨系統',
      'Light Mode': '淺色模式',
      'Dark Mode': '深色模式',
      'Too many tabs, handled.': '分頁再多，也能理清。',
      'See every tab across every window in one searchable workspace.':
        '在一個可搜尋的工作區裡查看所有視窗中的分頁。',
      'Free and open source. Your tab data stays in your browser.':
        '免費開源。分頁資料留在你的瀏覽器中。',
      'Get Tab Manager v2 for Chrome': '取得 Chrome 版 Tab Manager v2',
      'Get Tab Manager v2 for Firefox': '取得 Firefox 版 Tab Manager v2',
      'Get Tab Manager v2 for Edge': '取得 Edge 版 Tab Manager v2',
      'Open Tab Manager v2 overview screenshot': '開啟 Tab Manager v2 總覽截圖',
      'Cross-window overview': '跨視窗總覽',
      'Overview screenshot in light theme with grouped tabs across multiple windows':
        '淺色主題下跨多個視窗顯示分頁群組的總覽截圖',
      'Overview screenshot in dark theme with grouped tabs across multiple windows':
        '深色主題下跨多個視窗顯示分頁群組的總覽截圖',
      'Watch the intro': '觀看介紹影片',
      'Video unavailable. Try again or': '影片無法播放。請重試或',
      'open the MP4 directly.': '直接開啟 MP4 檔案。',
      'Tab Manager v2 introduction': 'Tab Manager v2 介紹影片',
      English: '英文',
      Play: '播放',
      Pause: '暫停',
      Mute: '靜音',
      Unmute: '開啟音效',
      'Previous screenshot': '上一張截圖',
      'Next screenshot': '下一張截圖',
      Overview: '總覽',
      Groups: '群組',
      Search: '搜尋',
      Duplicates: '重複項',
      Shortcuts: '快速鍵',
      Focus: '聚焦',
      Settings: '設定',
      Commands: '指令',
      Screenshots: '截圖',
      'Screenshot Theme Toggle': '截圖主題切換',
      Light: '淺色',
      Dark: '深色',
      'Show light screenshots': '顯示淺色截圖',
      'Show dark screenshots': '顯示深色截圖',
      'Open tab group editing screenshot': '開啟分頁群組編輯截圖',
      'Edit your browser’s tab groups': '編輯瀏覽器分頁群組',
      'Tab group editing screenshot in light theme':
        '淺色主題下的分頁群組編輯截圖',
      'Tab group editing screenshot in dark theme':
        '深色主題下的分頁群組編輯截圖',
      'Edit your browser’s tab groups where supported by the browser.':
        '在瀏覽器支援時，直接編輯瀏覽器分頁群組。',
      'Open search with tab groups screenshot': '開啟分頁群組搜尋截圖',
      'Search across windows and groups': '跨視窗與群組搜尋',
      'Search across grouped tabs in light theme':
        '淺色主題下跨已分組分頁搜尋的截圖',
      'Search across grouped tabs in dark theme':
        '深色主題下跨已分組分頁搜尋的截圖',
      'Search across windows and grouped tabs from one place.':
        '從一個地方搜尋多個視窗和已分組的分頁。',
      'Open duplicate cleanup screenshot': '開啟重複分頁清理截圖',
      'Duplicate cleanup': '重複分頁清理',
      'Duplicate tab cleanup screenshot in light theme':
        '淺色主題下的重複分頁清理截圖',
      'Duplicate tab cleanup screenshot in dark theme':
        '深色主題下的重複分頁清理截圖',
      'Spot duplicate tabs fast and close them in bulk.':
        '快速找出重複分頁，並批次關閉。',
      'Open keyboard shortcuts screenshot': '開啟快速鍵截圖',
      'Keyboard shortcuts': '快速鍵',
      'Keyboard shortcuts screenshot in light theme': '淺色主題下的快速鍵截圖',
      'Keyboard shortcuts screenshot in dark theme': '深色主題下的快速鍵截圖',
      'Learn the shortcut map without leaving the interface.':
        '不用離開介面，就能查看快速鍵說明。',
      'Open grouped tabs support screenshot': '開啟分頁群組聚焦截圖',
      'Focused group view': '聚焦分頁群組檢視',
      'Grouped tabs support screenshot in light theme':
        '淺色主題下的分頁群組聚焦截圖',
      'Grouped tabs support screenshot in dark theme':
        '深色主題下的分頁群組聚焦截圖',
      'Stay oriented inside large tab groups where supported by the browser.':
        '在瀏覽器支援時，即使瀏覽器分頁群組很大，也能保持清楚。',
      'Open settings screenshot': '開啟設定截圖',
      'Customize the view': '自訂檢視',
      'Settings screenshot in light theme': '淺色主題下的設定截圖',
      'Settings screenshot in dark theme': '深色主題下的設定截圖',
      'Adjust the view to match your workflow.': '按照你的使用習慣調整檢視。',
      'Watch the scale demo': '觀看大量分頁示範',
      'Watch the integration test video': '觀看整合測試影片',
      Performance: '效能',
      '1,000+ tabs, one clear view.': '1,000 多個分頁，一目了然。',
      'Your browser does not support embedded videos. You can download the scale demo video directly instead.':
        '你的瀏覽器不支援嵌入式影片。你可以改為直接下載規模演示影片。',
      'Recorded with 1,024 local sample tabs and unloaded background pages. This demonstrates Tab Manager’s interface, not website loading speed.':
        '使用 1,024 個本機範例分頁錄製，背景頁面已卸載。此影片展示 Tab Manager 的介面，而非網站載入速度。',
      Testing: '測試',
      'Every change, tested end to end.': '每次變更，都經過端對端測試。',
      'Watch automated checks of search, grouping, cleanup, shortcuts, and settings, played at 10× speed.':
        '以 10 倍速觀看搜尋、分組、清理、快速鍵和設定的自動檢查。',
      'Your browser does not support embedded videos. You can download the integration test video directly instead.':
        '你的瀏覽器不支援嵌入式影片。你可以改為直接下載整合測試影片。',
      'Why People Switch': '為什麼會換用它',
      'Stop hunting through tabs one window at a time.':
        '別再一個視窗一個視窗找分頁。',
      'When your browser turns into a working set, the hard part is no longer opening tabs. It is finding, comparing, and cleaning them up quickly.':
        '當瀏覽器變成你的工作台，難的已經不是開啟分頁，而是快速找到、比較和整理它們。',
      'The Old Way': '舊方式',
      'Browser tab bars and switching windows': '瀏覽器分頁列和來回切換視窗',
      'Manual Scanning': '手動查找',
      'Scan tiny favicons and truncated titles across multiple windows just to find one tab.':
        '為了找一個分頁，只能在多個視窗裡掃視小小的網站圖示和被截斷的標題。',
      'One at a Time': '一個一個處理',
      'Move, close, or regroup tabs individually with no fast way to act on a set.':
        '移動、關閉或重新分組都得逐個操作，無法快速處理一整組相關分頁。',
      'Duplicates Pile Up': '重複分頁越積越多',
      'Duplicate tabs stay scattered across windows until you notice them manually.':
        '重複分頁散落在各個視窗裡，除非你手動發現它們。',
      'Window Hopping': '來回切換視窗',
      'Jump between windows just to understand what is open and where it lives.':
        '想弄清楚開了什麼、在哪裡，只能在視窗之間跳來跳去。',
      'The Better Way': '更好的方式',
      'One searchable workspace': '一個可搜尋的工作區',
      'Find Tabs Fast': '快速找分頁',
      'Search every open tab by title or URL from one place.':
        '在一個地方按標題或網址搜尋所有開啟的分頁。',
      'Act on Matches at Once': '一次處理所有符合項目',
      'Select related tabs and move, group, or close them together.':
        '選取相關分頁，一起移動、分組或關閉。',
      'Clear Clutter Quickly': '快速清理雜亂',
      'Spot duplicate tabs and clean them up before they pile up.':
        '在重複分頁越積越多前，先找出來並清理掉。',
      'See the Whole Session': '看清整個工作階段',
      'Keep windows and your browser’s tab groups in a single focused view where supported by the browser.':
        '把視窗和瀏覽器分頁群組集中在一個清晰檢視中；是否支援取決於瀏覽器。',
      'Common Workflows': '常用情境',
      'The jobs people open it for.': '大家打開它，通常就是為了這些事。',
      'Find the page you need, tidy up extra tabs, or organize a busy browser.':
        '找到需要的頁面，清理多餘分頁，讓瀏覽器更有條理。',
      'Find any tab quickly': '快速找到分頁',
      'Search across all your windows by page title or website address.':
        '依頁面標題或網址搜尋所有視窗中的分頁。',
      'Organize tabs together': '一起整理分頁',
      'Move several tabs between windows, or keep related pages in named, colored groups. Drag to arrange them or right-click for more actions.':
        '在視窗之間移動多個分頁，或用名稱和顏色分組整理相關頁面。拖曳調整順序，按右鍵查看更多操作。',
      'Clean up duplicates': '清理重複分頁',
      'Find repeated tabs and close the extras to make your browser easier to manage.':
        '找出重複分頁並關閉多餘的頁面，讓瀏覽器更好管理。',
      'Copy and share tabs': '複製和分享分頁',
      'Copy page titles and links, or download a list for later. Expand long titles and addresses to read and copy the full text.':
        '複製頁面標題和連結，或下載清單供日後使用。展開長標題和網址，閱讀和複製完整內容。',
      'Find an action quickly': '快速找到操作',
      'Select a few tabs, then type to find actions to move, copy, or save them together. Use shortcuts to keep your hands on the keyboard.':
        '選取多個分頁，輸入文字即可找到移動、複製或儲存它們的操作。使用快速鍵，全程無需離開鍵盤。',
      'Make it comfortable': '調成你喜歡的樣子',
      'Adjust colors, text size, and layout. Search settings and see previews as you make changes.':
        '調整顏色、文字大小和版面。搜尋設定，修改時即可查看預覽。',
      'Before You Install': '安裝前常見問題',
      'Common questions before you add it.':
        '新增擴充功能前，先看這些常見問題。',
      'Does it work with Safari?': '支援 Safari 嗎？',
      'Where are my settings stored?': '我的設定存在哪裡？',
      'Settings are stored in browser sync storage when the browser supports it. If sync storage is unavailable, the extension falls back to local storage so everything still works.':
        '瀏覽器支援同步儲存時，設定會保存在瀏覽器同步儲存中。如果同步儲存不可用，擴充功能會改用本機儲存，功能照常可用。',
      'What permissions does the extension need?': '擴充功能需要哪些權限？',
      'Does it work with browser tab groups?': '它支援瀏覽器分頁群組嗎？',
      'Yes, where supported by the browser. Tab Manager v2 lets you manage your browser’s tab groups directly without leaving the extension.':
        '支援，前提是瀏覽器本身支援。Tab Manager v2 讓你不用離開擴充功能，就能直接管理瀏覽器分頁群組。',
      'Can I rename windows?': '我可以重新命名視窗嗎？',
      'Yes, on supported browsers. Use the window menu or Option/Alt-click the title to edit its label in Tab Manager v2. Labels clear when the browser restarts.':
        '可以，前提是瀏覽器支援。使用視窗選單，或按住 Option/Alt 鍵點擊視窗標題，即可在 Tab Manager v2 中編輯視窗標籤。瀏覽器重新啟動後會清除這些標籤。',
      'See permission names': '查看權限名稱',
      Issues: '問題回報',
      'Privacy Policy': '隱私權政策',
      'Back to Top': '回到頂端',
    },
  }
  const localizedHtml = {
    'zh-Hans': {
      'faq.safariBody':
        '支持。Safari macOS 版 Tab Manager v2 已在 <a href="https://apps.apple.com/us/app/tab-manager-v2/id6758364114">Mac App Store</a> 免费上架。你可以搜索打开的标签页、关闭重复项并批量操作。请查看 <a href="support/#safari">Safari 设置和支持的功能</a>。',
      'faq.permissionsSummary':
        '扩展需要访问打开的标签页、窗口和保存的设置。Safari 会请求网站访问权限以显示标题和网址。Chrome、Edge 和 Firefox 还提供可选的浏览历史搜索。标签页数据留在你的浏览器中。',
      'faq.permissionsBody':
        '权限因浏览器而异。所有版本使用 <code>tabs</code> 和 <code>storage</code>。Chrome、Edge 和 Firefox 使用 <code>history</code> 提供可选的历史搜索，并在支持时使用 <code>tabGroups</code>；Firefox 还使用 <code>contextualIdentities</code> 和 <code>cookies</code> 支持容器。Safari 使用已有的网站访问权限加载图标；可在设置中请求缺少的权限。没有分析或跟踪。',
      'media.browserNote':
        '画面录制于 Chrome。<a href="support/#browser-features">查看各浏览器支持的功能。</a>',
      'install.safariNote':
        'Safari 版本需要 macOS 14 或更高版本。<a href="support/#safari">设置和支持的功能</a>。',
    },
    'zh-Hant': {
      'faq.safariBody':
        '支援。Safari macOS 版 Tab Manager v2 已在 <a href="https://apps.apple.com/us/app/tab-manager-v2/id6758364114">Mac App Store</a> 免費上架。你可以搜尋開啟的分頁、關閉重複項並批次操作。請查看 <a href="support/#safari">Safari 設定和支援的功能</a>。',
      'faq.permissionsSummary':
        '擴充功能需要存取開啟的分頁、視窗和儲存的設定。Safari 會要求網站存取權限以顯示標題和網址。Chrome、Edge 和 Firefox 還提供可選的瀏覽紀錄搜尋。分頁資料留在你的瀏覽器中。',
      'faq.permissionsBody':
        '權限因瀏覽器而異。所有版本使用 <code>tabs</code> 和 <code>storage</code>。Chrome、Edge 和 Firefox 使用 <code>history</code> 提供可選的歷史紀錄搜尋，並在支援時使用 <code>tabGroups</code>；Firefox 還使用 <code>contextualIdentities</code> 和 <code>cookies</code> 支援容器。Safari 使用已有的網站存取權限載入圖示；可在設定中要求缺少的權限。沒有分析或追蹤。',
      'media.browserNote':
        '畫面錄製於 Chrome。<a href="support/#browser-features">查看各瀏覽器支援的功能。</a>',
      'install.safariNote':
        'Safari 版本需要 macOS 14 或以上版本。<a href="support/#safari">設定和支援的功能</a>。',
    },
  }
  const translatableAttributes = [
    'aria-label',
    'title',
    'alt',
    'data-title',
    'data-light-title',
    'data-dark-title',
    'data-light-alt',
    'data-dark-alt',
    'content',
    'label',
  ]
  const originalTextNodes = new WeakMap()
  const originalAttributes = new WeakMap()
  const originalHtmlBlocks = new WeakMap()
  let originalStructuredData = null
  let lightbox = null
  let selectedScreenshotTheme = null
  let videoJsReady
  const preparedVideos = new WeakSet()
  const videoPlayers = new WeakMap()

  function getCurrentLanguage() {
    return site.getLanguage()
  }

  function getResolvedTheme() {
    return site.getResolvedTheme()
  }

  function normalizeCopy(value) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function getLocalizedCopy(language, englishCopy) {
    if (language === fallbackLanguage) {
      return englishCopy
    }

    return localizedCopy[language]?.[englishCopy] || englishCopy
  }

  function translateTextNodes(language) {
    const textWalker = document.createTreeWalker(
      document.documentElement,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parentElement = node.parentElement
          if (!parentElement || !normalizeCopy(node.nodeValue)) {
            return NodeFilter.FILTER_REJECT
          }

          if (
            parentElement.closest(
              '[data-i18n-html], [data-site-appearance], .site-header, #theme-announcement, #language-announcement, code, script, style, svg',
            )
          ) {
            return NodeFilter.FILTER_REJECT
          }

          return NodeFilter.FILTER_ACCEPT
        },
      },
    )

    const textNodes = []
    while (textWalker.nextNode()) {
      textNodes.push(textWalker.currentNode)
    }

    textNodes.forEach((node) => {
      if (!originalTextNodes.has(node)) {
        originalTextNodes.set(node, node.nodeValue)
      }

      const originalText = originalTextNodes.get(node)
      const normalizedText = normalizeCopy(originalText)
      const localizedText = getLocalizedCopy(language, normalizedText)

      if (localizedText === normalizedText) {
        node.nodeValue = originalText
        return
      }

      const leadingWhitespace = originalText.match(/^\s*/)?.[0] || ''
      const trailingWhitespace = originalText.match(/\s*$/)?.[0] || ''
      node.nodeValue = `${leadingWhitespace}${localizedText}${trailingWhitespace}`
    })
  }

  function translateAttributes(language) {
    const attributeSelector = translatableAttributes
      .map((attribute) => `[${attribute}]`)
      .join(',')

    document.querySelectorAll(attributeSelector).forEach((element) => {
      if (element.closest('.site-header, [data-site-appearance]')) return
      if (!originalAttributes.has(element)) {
        originalAttributes.set(element, {})
      }

      const originals = originalAttributes.get(element)
      translatableAttributes.forEach((attribute) => {
        if (!element.hasAttribute(attribute)) {
          return
        }

        if (!Object.prototype.hasOwnProperty.call(originals, attribute)) {
          originals[attribute] = element.getAttribute(attribute)
        }

        const originalAttribute = originals[attribute]
        const normalizedAttribute = normalizeCopy(originalAttribute)
        const localizedAttribute = getLocalizedCopy(
          language,
          normalizedAttribute,
        )

        element.setAttribute(attribute, localizedAttribute)
      })
    })
  }

  function linkDestination(link) {
    const url = new URL(link.href)
    if (url.origin === location.origin) url.searchParams.delete('lang')
    return url.href
  }

  function translateHtmlBlocks(language) {
    document.querySelectorAll('[data-i18n-html]').forEach((element) => {
      if (!originalHtmlBlocks.has(element)) {
        originalHtmlBlocks.set(element, element.innerHTML)
      }

      const key = element.getAttribute('data-i18n-html')
      const html =
        language === fallbackLanguage
          ? originalHtmlBlocks.get(element)
          : localizedHtml[language]?.[key] || originalHtmlBlocks.get(element)
      if (element.innerHTML === html) return

      const focused = document.activeElement
      const destination =
        focused?.matches('a[href]') && element.contains(focused)
          ? linkDestination(focused)
          : null
      element.innerHTML = html
      if (destination) {
        const replacement = Array.from(
          element.querySelectorAll('a[href]'),
        ).find((link) => linkDestination(link) === destination)
        replacement?.focus({ preventScroll: true })
      }
    })
  }

  function updateStructuredData(language) {
    const structuredData = document.querySelector(
      'script[type="application/ld+json"]',
    )
    if (!structuredData) {
      return
    }

    if (originalStructuredData === null) {
      originalStructuredData = structuredData.textContent
    }

    try {
      const data = JSON.parse(originalStructuredData)
      if (typeof data.description === 'string') {
        data.description = getLocalizedCopy(language, data.description)
      }
      structuredData.textContent = JSON.stringify(data, null, 8)
    } catch {
      structuredData.textContent = originalStructuredData
    }
  }

  function applyTranslations(language) {
    document.getElementById('main-content').lang = language
    translateHtmlBlocks(language)
    translateTextNodes(language)
    translateAttributes(language)
    updateStructuredData(language)
    document.title = getLocalizedCopy(
      language,
      'Tab Manager v2 - See every tab across every window.',
    )
  }

  function announceScreenshotTheme(theme) {
    if (!screenshotThemeAnnouncement) {
      return
    }
    const language = getCurrentLanguage()
    screenshotThemeAnnouncement.textContent =
      localizedAnnouncements[language]?.screenshotTheme[theme] ||
      localizedAnnouncements[fallbackLanguage].screenshotTheme[theme]
  }

  function updateScreenshotControls(activeTheme) {
    // Hover and system changes can switch the preview while a radio has focus.
    // Keep that radio as the sole tab stop until focus leaves the group.
    const tabStop =
      document.querySelector('.screenshot-theme-btn:focus') ||
      screenshotThemeButtons[activeTheme]
    Object.entries(screenshotThemeButtons).forEach(([theme, button]) => {
      if (!button) {
        return
      }
      const isActive = theme === activeTheme
      button.classList.toggle('active', isActive)
      button.setAttribute('aria-checked', String(isActive))
      button.tabIndex = button === tabStop ? 0 : -1
    })
  }

  function applyScreenshotTheme(theme, options = {}) {
    if (theme !== 'light' && theme !== 'dark') {
      return
    }

    const { announce = false } = options

    screenshotVariantFrames.forEach((frame) =>
      site.applyScreenshotVariant(frame, theme),
    )

    gallery?.refresh()
    updateScreenshotControls(theme)

    if (announce) {
      announceScreenshotTheme(theme)
    }

    document.dispatchEvent(new CustomEvent('screenshots-theme-updated'))
  }

  function getActiveScreenshotTheme() {
    return selectedScreenshotTheme || getResolvedTheme()
  }

  function syncScreenshotThemeWithPage(options = {}) {
    applyScreenshotTheme(getActiveScreenshotTheme(), options)
  }

  function selectScreenshotTheme(theme, announce = true) {
    selectedScreenshotTheme = theme
    syncScreenshotThemeWithPage({ announce })
  }

  Object.entries(screenshotThemeButtons).forEach(([theme, button]) => {
    if (!button) {
      return
    }

    button.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') {
        return
      }
      selectScreenshotTheme(theme)
    })

    button.addEventListener('focus', () => {
      selectScreenshotTheme(theme)
    })

    button.addEventListener('blur', () => {
      updateScreenshotControls(getActiveScreenshotTheme())
    })

    button.addEventListener('click', (event) => {
      event.preventDefault()
      selectScreenshotTheme(theme)
    })
  })

  function setupGallery() {
    const gallery = document.getElementById('screenshots')
    const frames = screenshotVariantFrames
    if (!gallery || !frames.length) return

    const stage = gallery.querySelector('.gallery-stage')
    const rail = gallery.querySelector('.gallery-thumbnails')
    const title = gallery.querySelector('.gallery-title')
    const counter = gallery.querySelector('.gallery-pager span')
    let current = 0

    const thumbnails = frames.map((frame, index) => {
      // WebKit can skip links on Tab unless they have an explicit tab stop.
      frame.tabIndex = 0

      const button = document.createElement('button')
      button.type = 'button'
      const image = document.createElement('img')
      image.alt = ''
      image.loading = 'lazy'
      button.append(image, frame.dataset.thumbLabel)
      button.addEventListener('click', () => show(index))
      rail.append(button)
      return button
    })

    function refresh() {
      frames.forEach((frame, index) => {
        const theme = frame.dataset.screenshotTheme
        const image = thumbnails[index].querySelector('img')
        const src = frame.dataset[theme + 'Src']
        if (image.getAttribute('src') !== src) image.src = src
      })
      title.textContent = frames[current].dataset.title
    }

    function show(index) {
      current = (index + frames.length) % frames.length
      frames.forEach((frame, i) => {
        frame.hidden = i !== current
        thumbnails[i].tabIndex = i === current ? 0 : -1
        thumbnails[i].setAttribute('aria-current', String(i === current))
      })
      title.textContent = frames[current].dataset.title
      counter.textContent = `${current + 1} / ${frames.length}`
      centerThumbnail()
    }

    function centerThumbnail() {
      // Only scroll the thumbnail strip, keeping the full image in view.
      const button = thumbnails[current]
      if (rail.scrollWidth > rail.clientWidth) {
        rail.scrollLeft =
          button.offsetLeft + (button.offsetWidth - rail.clientWidth) / 2
      }
    }

    function focusCurrent() {
      frames[current].focus({ preventScroll: true })
    }

    gallery
      .querySelector('.gallery-prev')
      .addEventListener('click', () => show(current - 1))
    gallery
      .querySelector('.gallery-next')
      .addEventListener('click', () => show(current + 1))
    gallery.addEventListener('keydown', (event) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        body.classList.contains('glightbox-open')
      )
        return

      // Tab leaves the theme picker without previewing the other theme.
      const themeButton = event.target.closest('.screenshot-theme-btn')
      if (themeButton) {
        const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
        if (arrows.includes(event.key)) {
          event.preventDefault()
          const nextTheme =
            getActiveScreenshotTheme() === 'light' ? 'dark' : 'light'
          const nextButton = screenshotThemeButtons[nextTheme]
          if (nextButton === themeButton) selectScreenshotTheme(nextTheme)
          else nextButton?.focus()
        }
        return
      }

      const next = {
        ArrowLeft: current - 1,
        ArrowRight: current + 1,
        Home: 0,
        End: frames.length - 1,
      }[event.key]
      if (next === undefined) return

      event.preventDefault()
      show(next)
      if (stage.contains(event.target)) focusCurrent()
      if (rail.contains(event.target))
        thumbnails[current].focus({ preventScroll: true })
    })

    let start
    stage.addEventListener(
      'touchstart',
      (event) => {
        start = event.touches.length === 1 ? event.touches[0] : null
      },
      { passive: true },
    )
    stage.addEventListener('touchend', (event) => {
      if (!start) return
      const dx = event.changedTouches[0].clientX - start.clientX
      const dy = event.changedTouches[0].clientY - start.clientY
      start = null
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        // Swiping should not also open the lightbox.
        if (event.cancelable) event.preventDefault()
        show(current + (dx < 0 ? 1 : -1))
      }
    })

    gallery.querySelector('.gallery-navigation').hidden = false
    gallery.classList.add('gallery-ready')
    show(0)
    if (window.ResizeObserver) new ResizeObserver(centerThumbnail).observe(rail)
    else window.addEventListener('resize', centerThumbnail)
    return { show, refresh, focusCurrent }
  }

  const gallery = setupGallery()
  const syncIntroPlayback = setupIntro()

  function getLightboxSkin() {
    return getResolvedTheme()
  }

  function createLightbox() {
    if (typeof window.GLightbox !== 'function') {
      return null
    }
    const viewer = window.GLightbox({
      selector: '.glightbox',
      touchNavigation: true,
      loop: true,
      autoplayVideos: false,
      skin: getLightboxSkin(),
      // destroy() clears event listeners before the close animation finishes
      // during a theme or language refresh. This callback survives the refresh.
      onClose() {
        gallery?.focusCurrent()
        syncIntroPlayback?.()
      },
    })
    viewer.on('open', () => {
      syncIntroPlayback?.()
      document.getElementById('glightbox-body')?.focus({ preventScroll: true })
    })
    // Escape can close the viewer before the slide animation finishes.
    viewer.on('slide_before_change', ({ current }) =>
      gallery?.show(current.index),
    )
    return viewer
  }

  function refreshLightbox() {
    if (!lightbox) {
      lightbox = createLightbox()
      return
    }
    lightbox.destroy()
    lightbox = createLightbox()
  }

  let currentSiteTheme = site.getTheme()
  let currentResolvedTheme = site.getResolvedTheme()

  document.addEventListener('site:language-change', () => {
    applyTranslations(getCurrentLanguage())
    syncScreenshotThemeWithPage()
  })
  document.addEventListener('site:theme-change', (event) => {
    const nextTheme = site.getTheme()
    const nextResolvedTheme = site.getResolvedTheme()
    if (
      event.detail.selection ||
      nextTheme !== currentSiteTheme ||
      nextResolvedTheme !== currentResolvedTheme
    ) {
      selectedScreenshotTheme = null
    }
    currentSiteTheme = nextTheme
    currentResolvedTheme = nextResolvedTheme
    syncScreenshotThemeWithPage()
  })
  document.addEventListener('screenshots-theme-updated', refreshLightbox)

  applyTranslations(getCurrentLanguage())
  syncScreenshotThemeWithPage()

  function setupIntro() {
    const intro = document.getElementById('video-tour')
    const video = intro?.querySelector('video')
    const link = intro?.querySelector('.intro-start')
    if (!video || !link) return

    const controls = intro.querySelector('.intro-controls')
    const failure = intro.querySelector('.intro-error')
    const playback = intro.querySelector('.intro-playback')
    const sound = intro.querySelector('.intro-sound')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const prefersManual = () =>
      reducedMotion.matches || navigator.connection?.saveData
    const inPictureInPicture = () =>
      document.pictureInPictureElement === video ||
      video.webkitPresentationMode === 'picture-in-picture'
    const pageCovered = () =>
      document.hidden || body.classList.contains('glightbox-open')

    // Only the initial start and a pause requested by the page allow autoplay.
    let playWhenVisible = true
    let startedManually = false
    let visible = false
    let inView = false
    let pendingAutoplay = false
    let settlingFragment = Boolean(window.location.hash)

    function updateControls() {
      const quiet = video.muted || video.volume === 0
      video.loop = quiet
      playback.firstElementChild.hidden = !video.paused
      playback.lastElementChild.hidden = video.paused
      sound.firstElementChild.hidden = !quiet
      sound.lastElementChild.hidden = quiet
    }

    function showPoster(failed) {
      const restoreFocus =
        document.activeElement === video ||
        controls.contains(document.activeElement)
      playWhenVisible = false
      video.hidden = true
      controls.hidden = true
      failure.hidden = !failed
      link.hidden = false
      if (restoreFocus) link.focus({ preventScroll: true })
    }

    function revealVideo() {
      const bounds = video.getBoundingClientRect()
      if (bounds.bottom > window.innerHeight || bounds.top < 0) {
        video.scrollIntoView({ block: 'center', behavior: 'instant' })
      }
    }

    function play(manual) {
      if (manual) startedManually = true
      const focusPlayer =
        document.activeElement === link || (manual && !link.hidden)
      if (!video.src || video.error || !failure.hidden) {
        video.poster = link.querySelector('img').src
        video.src = link.href
      }
      failure.hidden = true
      link.hidden = true
      video.hidden = false
      controls.hidden = false
      if (focusPlayer) video.focus({ preventScroll: true })
      if (manual && !inPictureInPicture()) revealVideo()
      // Consume the request now. Native Pause can precede the queued play event.
      playWhenVisible = false
      pendingAutoplay = !startedManually
      video.play().catch((error) => {
        if (!video.paused) return
        pendingAutoplay = false
        if (error.name === 'AbortError') return
        // Leave native controls available if the browser blocks autoplay.
        playWhenVisible = false
        if (error.name !== 'NotAllowedError') showPoster(true)
        else if (!manual && !video.currentTime) showPoster(false)
      })
    }

    function syncPlayback() {
      if (inPictureInPicture()) return
      const blockAutoplay =
        !startedManually && (settlingFragment || prefersManual())
      if (pageCovered() || !visible || blockAutoplay) {
        if (!video.paused) {
          playWhenVisible = true
          video.pause()
        }
      } else if (inView && video.paused && playWhenVisible) {
        play(false)
      }
    }

    video.addEventListener('play', () => {
      // Native Play is a manual start even after a temporary automatic pause.
      if (!video.paused) {
        playWhenVisible = false
        if (!pendingAutoplay) startedManually = true
      }
      pendingAutoplay = false
      // Native Play can still be reached below the observer's stop threshold.
      if (!video.paused && !inPictureInPicture()) {
        if (pageCovered()) syncPlayback()
        else if (!visible) revealVideo()
      }
      updateControls()
    })
    // Pause events may belong to an earlier scroll. They only update the UI.
    video.addEventListener('pause', updateControls)
    video.addEventListener('volumechange', updateControls)
    video.addEventListener('error', () => showPoster(true))

    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)
        return
      event.preventDefault()
      play(true)
    })
    playback.addEventListener('click', () => {
      if (video.paused) play(true)
      else video.pause()
    })
    sound.addEventListener('click', () => {
      if (!video.volume) {
        video.volume = 1
        video.muted = false
      } else {
        video.muted = !video.muted
      }
    })
    updateControls()

    document.addEventListener('visibilitychange', syncPlayback)
    video.addEventListener('leavepictureinpicture', syncPlayback)
    video.addEventListener('webkitpresentationmodechanged', syncPlayback)
    reducedMotion.addEventListener('change', syncPlayback)
    navigator.connection?.addEventListener('change', syncPlayback)

    // A direct link can scroll through the intro on the way to another section.
    // Wait for the initial scroll to settle before requesting the MP4.
    if (settlingFragment) {
      let timer
      function waitForScrollEnd() {
        clearTimeout(timer)
        timer = setTimeout(() => {
          window.removeEventListener('scroll', waitForScrollEnd)
          settlingFragment = false
          syncPlayback()
        }, 150)
      }
      window.addEventListener(
        'load',
        () => {
          window.addEventListener('scroll', waitForScrollEnd)
          waitForScrollEnd()
        },
        { once: true },
      )
    }

    // Separate start and stop thresholds avoid flickering at the viewport edge.
    const observer = new IntersectionObserver(
      (entries) => {
        const { intersectionRatio } = entries[entries.length - 1]
        visible = intersectionRatio >= 0.12
        inView = intersectionRatio >= 0.6
        syncPlayback()
      },
      { threshold: [0, 0.12, 0.6] },
    )
    observer.observe(intro.querySelector('.intro-frame'))
    return syncPlayback
  }

  function loadVideoJs() {
    if (!videoJsReady) {
      const stylesheet = document.createElement('link')
      stylesheet.rel = 'stylesheet'
      stylesheet.href = 'assets/vendor/videojs/video-js.min.css'
      const script = document.createElement('script')
      script.src = 'assets/vendor/videojs/video.min.js'

      videoJsReady = Promise.all(
        [stylesheet, script].map(
          (asset) =>
            new Promise((resolve, reject) => {
              asset.onload = resolve
              asset.onerror = reject
              document.head.append(asset)
            }),
        ),
      ).then(
        () => window.videojs,
        () => null,
      )
    }

    return videoJsReady
  }

  function prepareVideo(video) {
    if (preparedVideos.has(video)) {
      return
    }

    preparedVideos.add(video)
    if (video.dataset.poster) {
      video.poster = video.dataset.poster
    }
    const track = video.querySelector('track[data-src]')
    if (track) {
      track.src = track.dataset.src
    }
    video.src = video.dataset.src
    video.hidden = false

    void loadVideoJs().then((videojs) => {
      // Replacing focused native controls can drop keyboard focus.
      if (
        typeof videojs !== 'function' ||
        video.contains(document.activeElement) ||
        !video.paused ||
        video.currentTime
      ) {
        return
      }

      const player = videojs(video, {
        fill: true,
        preload: 'none',
      })
      videoPlayers.set(video, player)
    })
  }

  disclosureVideos.forEach((disclosure) => {
    const video = disclosure.querySelector('.scale-demo-video')
    if (!video) {
      return
    }

    function updateVideo() {
      if (disclosure.open) {
        prepareVideo(video)
      } else {
        const player = videoPlayers.get(video)
        if (player) {
          player.pause()
        } else {
          video.pause()
        }
      }
    }

    if (disclosure.open) {
      prepareVideo(video)
    }
    disclosure.addEventListener('toggle', updateVideo)
  })

  // Enable :active states on iOS Safari
  document.addEventListener('touchstart', () => {}, { passive: true })

  requestAnimationFrame(() => {
    body.classList.remove('preload')
  })

  const observer = new IntersectionObserver(
    (entries, instance) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return
        }
        entry.target.classList.add('visible')
        instance.unobserve(entry.target)
      })
    },
    {
      root: null,
      rootMargin: '0px',
      threshold: 0.12,
    },
  )

  document.querySelectorAll('.fade-in').forEach((element) => {
    observer.observe(element)
  })

  const backToTopBtn = document.getElementById('backToTop')

  if (backToTopBtn) {
    const mediaRegions = Array.from(
      document.querySelectorAll(
        '#video-tour, #screenshots, .scale-demo-disclosure',
      ),
    )
    function updateBackToTop() {
      const button = backToTopBtn.getBoundingClientRect()
      const overlapsMedia = mediaRegions.some((region) => {
        const bounds = region.getBoundingClientRect()
        return (
          button.left < bounds.right &&
          button.right > bounds.left &&
          button.top < bounds.bottom &&
          button.bottom > bounds.top
        )
      })
      backToTopBtn.classList.toggle(
        'visible',
        window.scrollY > 300 && !overlapsMedia,
      )
    }
    window.addEventListener('scroll', updateBackToTop)
    window.addEventListener('resize', updateBackToTop)
    if (window.ResizeObserver) {
      const mediaResize = new ResizeObserver(updateBackToTop)
      mediaRegions.forEach((region) => mediaResize.observe(region))
    }
    updateBackToTop()

    backToTopBtn.addEventListener('click', () => {
      window.scrollTo({
        top: 0,
        behavior: 'smooth',
      })
    })
  }
})
