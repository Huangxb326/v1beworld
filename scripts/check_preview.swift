import AppKit
import WebKit

@main struct OfflinePreviewCheck {
    @MainActor static func main() async throws {
        guard CommandLine.arguments.count == 3 else {
            print("Usage: check-preview FILE OUTPUT-DIRECTORY")
            exit(2)
        }
        let input = URL(fileURLWithPath: CommandLine.arguments[1])
        let work = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        try FileManager.default.createDirectory(at: work.appendingPathComponent("rules"), withIntermediateDirectories: true)
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let store = WKContentRuleListStore(url: work.appendingPathComponent("rules"))!
        guard let rules = try await store.compileContentRuleList(forIdentifier: "OfflinePreview", encodedContentRuleList: """
            [{"trigger":{"url-filter":"^http"},"action":{"type":"block"}}]
            """) else { print("Offline rule did not compile"); exit(2) }
        config.userContentController.add(rules)
        config.userContentController.addUserScript(WKUserScript(source: """
            window.testErrors=[];
            window.testWarnings=[];
            for(const [method, target] of [['error',testErrors],['warn',testWarnings]]){
              const original=console[method].bind(console);
              console[method]=(...args)=>{target.push(args.map(String).join(' '));original(...args)};
            }
            addEventListener('error',e=>testErrors.push(e.message));
            addEventListener('unhandledrejection',e=>testErrors.push(String(e.reason)));
            """,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let folder = input.deletingLastPathComponent()
        let homepage = input.lastPathComponent == "index.html" && folder.lastPathComponent == "docs"
        if homepage {
            if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
            // In a hidden test window WebKit can suspend both the homepage
            // and the embedded player's animation frames.
            config.userContentController.addUserScript(WKUserScript(source: """
                if (document.visibilityState === 'hidden') {
                  Object.defineProperty(document, 'hidden', {value:false, configurable:true});
                  window.requestAnimationFrame = f => setTimeout(() => f(performance.now()), 16);
                  window.cancelAnimationFrame = id => clearTimeout(id);
                }
                """,injectionTime:.atDocumentStart,forMainFrameOnly:false))
            // Exercise startup before the globe has a usable theme color.
            config.userContentController.addUserScript(WKUserScript(source: """
                document.addEventListener('readystatechange', () => {
                  if (document.readyState === 'interactive')
                    document.documentElement.style.setProperty('--peach','invalid-color','important');
                });
                """,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        let size=NSRect(x:0,y:0,width:1440,height:920)
        let web=WKWebView(frame:size,configuration:config)
        let window=NSWindow(contentRect:size,styleMask:[.titled],backing:.buffered,defer:false)
        window.contentView=web
        window.makeKeyAndOrderFront(nil)
        let catalog = input.lastPathComponent == "index.html" && folder.lastPathComponent == "worlds"
        let page = catalog ? URL(string:"index.html?lang=en&keep=1#main",relativeTo:folder)!.absoluteURL : input
        web.loadFileURL(page,allowingReadAccessTo:catalog ? folder.deletingLastPathComponent() : folder)

        func evaluate(_ script:String) async throws -> Any { try await web.evaluateJavaScript(script) as Any }
        func wait(_ label:String,_ condition:String) async throws {
            for _ in 1...320 {
                let answer=try? await evaluate("""
                    if(typeof tick==='function'){
                      Object.defineProperty(document,'hidden',{value:false,configurable:true});
                      tick(performance.now());
                    }
                    Boolean(\(condition));
                    """)
                if answer as? Bool == true {return}
                try await Task.sleep(for:.milliseconds(200))
            }
            let state=(try? await evaluate("JSON.stringify({title:document.title, loading:document.getElementById('loading')?.textContent, errors:window.testErrors, warnings:window.testWarnings})")) ?? "Unavailable"
            print("Timed out \(label): \(state)")
            exit(2)
        }
        func snapshot(_ name:String) async throws {
            try await Task.sleep(for:.milliseconds(300))
            _ = try await evaluate("canvas.getAnimations().forEach(animation=>animation.finish()); true")
            let image=try await web.takeSnapshot(configuration:nil)
            guard let tiff=image.tiffRepresentation,let bitmap=NSBitmapImageRep(data:tiff),let data=bitmap.representation(using:.png,properties:[:]) else {exit(2)}
            try data.write(to:work.appendingPathComponent(name+".png"))
        }
        func checkLanguage(film: Bool) async throws {
            let ok = try await evaluate("""
                (() => {
                  const $ = id => document.getElementById(id);
                  const url = new URL(location.href), length = history.length;
                  const links = [...document.querySelectorAll('.catalog-entry')];
                  const locales = ['zh-Hans', 'zh-Hant', 'en'];
                  if (\(catalog)) locales.push('zh-Hans');
                  for (const code of locales) {
                    if (\(film)) $('filmLang').click();
                    else {
                      $('languageSelect').click();
                      $('languageOptions').querySelector('[data-locale="' + code + '"]').click();
                    }
                    url.searchParams.set('lang',code);
                    if (document.documentElement.lang !== code || location.href !== url.href || history.length !== length) return false;
                    if (links.some(a => new URL(a.href).searchParams.get('lang') !== code)) return false;
                  }
                  return true;
                })()
                """)
            guard ok as? Bool == true else { print("Language change did not update the address"); exit(2) }
        }
        if homepage {
            try await wait("homepage preview with invalid theme color",
                           "document.querySelector('#feature')?.classList.contains('ready')")
            let ok = try await evaluate("""
                (() => {
                  const root = document.documentElement;
                  const badge = document.querySelector('#globe canvas');
                  const snapshot = () => badge.toDataURL();
                  if (getComputedStyle(root).getPropertyValue('--peach').trim() !== 'invalid-color') return false;
                  const fallback = snapshot();
                  document.getElementById('globe').click();
                  const map = document.getElementById('planet');
                  if (!map.getContext('2d').getImageData(0,0,map.width,map.height).data.some(x => x)) return false;
                  document.getElementById('picker').close();
                  root.style.setProperty('--peach','#3589be','important');
                  document.getElementById('languageSelect').click();
                  document.querySelector('#languageOptions [data-locale="zh-Hans"]').click();
                  return snapshot() !== fallback && !testErrors.length;
                })()
                """)
            guard ok as? Bool == true else { print("Globe fallback or theme recovery failed"); exit(2) }
            print("Verified homepage preview and both globes with a late theme color")
            _ = try await evaluate("""
                window.homeShot = document.getElementById('shot-index').textContent;
                window.walkButton = document.querySelector('[data-action="walk"]');
                window.feature = document.getElementById('feature');
                document.getElementById('enter').click();
                true
                """)
            try await wait("overview entry", """
                feature.classList.contains('expanded') && !feature.classList.contains('walking') &&
                document.getElementById('world-mode').textContent === '全景' &&
                ['enter','open-world'].every(id => {
                  const q = new URL(document.getElementById(id).href).searchParams;
                  return q.get('view') === 'iso' && !q.has('shot') && !q.has('room');
                })
                """)
            if try await evaluate("!walkButton.hidden") as? Bool == true {
                _ = try await evaluate("walkButton.click(); true")
                try await wait("manual walk", "feature.classList.contains('walking')")
                _ = try await evaluate("walkButton.click(); true")
                try await wait("return to overview", "!feature.classList.contains('walking') && document.getElementById('world-mode').textContent === '全景'")
            }
            _ = try await evaluate("document.getElementById('leave').click(); true")
            try await wait("restore home shot", "!feature.classList.contains('expanded') && document.getElementById('shot-index').textContent === homeShot")
            web.configuration.userContentController.addUserScript(WKUserScript(source: """
                document.addEventListener('DOMContentLoaded', () => {
                  window.earlyEntry = !document.getElementById('feature').classList.contains('ready');
                  document.getElementById('enter').click();
                });
                """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            web.loadFileURL(page, allowingReadAccessTo: folder)
            try await wait("overview entry while loading", """
                window.earlyEntry && document.getElementById('feature').classList.contains('expanded') &&
                !document.getElementById('feature').classList.contains('walking') &&
                new URL(document.getElementById('open-world').href).searchParams.get('view') === 'iso'
                """)
            print("Verified immediate and queued overview entry, optional walk and return to the home shot")
            return
        }
        if catalog {
            let ready = "document.querySelectorAll('.catalog-entry').length > 0 && !document.getElementById('catalog-filters').hidden"
            try await wait("English catalog", ready + " && document.documentElement.lang==='en'")
            try await checkLanguage(film: false)
            _ = try await evaluate("window.beforeReload=true; location.reload(); true")
            try await wait("catalog language after reload", "!window.beforeReload && " + ready +
                " && document.documentElement.lang==='zh-Hans' && location.search==='?lang=zh-Hans&keep=1' && location.hash==='#main'")
            print("Verified catalog language, links and reload")
            return
        }
        try await wait("local file render", "typeof shown==='number' && shown>0 && document.getElementById('loading').hidden")
        guard try await evaluate("location.protocol === 'file:'") as? Bool == true else { exit(2) }
        if try await evaluate("typeof cinema!=='undefined' && !!cinema?.active") as? Bool == true {
            try await checkLanguage(film: true)
            _ = try await evaluate("window.beforeAtlas=shown;$('filmAtlas').click();true")
            try await wait("return to atlas", "!cinema.active && shown>window.beforeAtlas")
        }
        if try await evaluate("Boolean(CITY.taiO)") as? Bool == true {
            try await snapshot("harbour")
            _ = try await evaluate("""
              window.testStart=season;
              new Function(profileConfig()+engine+';if(taiOSmallLamps.length!==6)throw Error("Missing bridge or shelter lights")')();
              $('compose').click();
              $('prompt').value='Sunset, twilight';
              $('apply').click();
              if(!$('directions').open || harbour.weatherKey)throw Error('Accepted conflicting weather');
              $('prompt').value='Sunset, drizzle, lights on';
              $('apply').click();
              if(harbour.weatherKey!=='dusk|drizzle|on')throw Error('Weather preview failed');
              $('compose').click();$('undo').click();
              if(season!==testStart || harbour.weatherKey)throw Error('Undo failed');
              $('tour').click();
              window.advanceTour=steps=>{
                window.testSeq=shown;
                for(let i=0;i<steps&&harbour.travelling;i++)harbour.frame(.1);
                camera={...goal};redraw();
              };
              advanceTour(140);true
              """)
            try await wait("bridge walk", "shown>testSeq && firstPerson && harbour.travelling && !transitionPending && $('loading').hidden")
            try await snapshot("harbour-walk")
            _ = try await evaluate("""
              $('focusMode').click();
              dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape'}));
              if(!firstPerson || !harbour.travelling || harbour.controlsHidden)throw Error('Failed to restore walk controls');
              advanceTour(400);true
              """)
            try await wait("stilt house entry", "shown>testSeq && visit?.layout.id===CITY.taiO.home && !transitionPending && $('loading').hidden")
            _ = try await evaluate("advanceTour(40);true")
            try await wait("end of walk", "shown>testSeq && !harbour.travelling && visit?.layout.id===CITY.taiO.home && goal.yaw===CITY.taiO.arrival.yaw")
            try await snapshot("harbour-home")
            // A compact weather menu must not steal Escape from a later
            // interaction or change the room while switching the weather.
            window.setContentSize(NSSize(width:390,height:798))
            try await wait("compact controls", "phone && !$('skyToggle').hidden && $('skyOptions').hidden && W===390")
            _ = try await evaluate("""
              window.testSeq=shown;
              $('skyToggle').click();
              if(!harbour.skyOpen)throw Error('Weather menu did not open');
              dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape'}));
              if(harbour.skyOpen||!firstPerson||!visit)throw Error('Escape left the room');
              $('skyToggle').click();
              $('skyOptions').querySelector('[data-preset=blue]').click();
              if(harbour.skyOpen||season!=='blue')throw Error('Weather menu did not close');
              true
              """)
            try await wait("compact room", "shown>testSeq && visit?.layout.id===CITY.taiO.home && firstPerson && !transitionPending")
            try await snapshot("harbour-portrait")
            window.setContentSize(size.size)
            try await wait("restore desktop", "!phone && $('skyToggle').hidden && !$('skyOptions').hidden && W===1440")
            _ = try await evaluate("window.testSeq=shown;$('door').click();true")
            try await wait("back to lane", "shown>testSeq && !visit && firstPerson && !transitionPending")
            _ = try await evaluate("window.testSeq=shown;$('cross').click();$('atlasOpen').click();true")
            try await wait("field guide", "shown>testSeq && !harbour.immersive && !firstPerson && view==='iso'")
        }
        try await checkLanguage(film: false)
        let street = try await evaluate("!document.getElementById('nature')") as? Bool == true
        let hasRooms = try await evaluate("interiorEntries.length > 0") as? Bool == true
        let hasStyles = try await evaluate("Boolean($('realisticOverview')) && !CITY.overviewOnly") as? Bool == true
        if hasRooms {
            // Synthetic clicks lack the trusted gesture required by the browser's pointer lock API.
            _ = try await evaluate("""
              window.testLockRequests=0;
              Object.defineProperty(document,'pointerLockElement',{configurable:true,writable:true,value:null});
              const setTestLock=element=>{
                document.pointerLockElement=element;
                document.dispatchEvent(new Event('pointerlockchange'));
              };
              canvas.requestPointerLock=()=>{testLockRequests++;setTestLock(canvas);return Promise.resolve()};
              document.exitPointerLock=()=>setTestLock(null);
              window.checkIndoorMouse=()=>{
                if(testLockRequests||document.pointerLockElement)throw Error('Entry click requested mouse lock');
                const {yaw,pitch}=goal;
                const near=(x,y)=>Math.abs(x-y)<.00001;
                const drag=(pointerType,pointerId)=>{
                  Object.assign(goal,{yaw,pitch});
                  for(const [type,x,y] of [['pointerdown',100,100],['pointermove',150,130],['pointerup',150,130]]){
                    canvas.dispatchEvent(new PointerEvent(type,{pointerId,pointerType,button:0,clientX:x,clientY:y,bubbles:true}));
                  }
                  return [yaw-goal.yaw,pitch-goal.pitch];
                };
                const capture=canvas.setPointerCapture;
                try{
                  canvas.setPointerCapture=()=>{};
                  const [mx,my]=drag('mouse',7001),[tx,ty]=drag('touch',7002);
                  // A 50 px swipe at the desktop test width uses the minimum touch gain of 0.18°/px.
                  if(!near(mx,8.1)||!near(my,3.78)||!near(tx,9)||!near(ty,3.15))throw Error('Indoor drag gain changed');
                  const click=()=>canvas.dispatchEvent(new PointerEvent('click',{pointerType:'mouse',detail:1,bubbles:true}));
                  click();
                  if(testLockRequests)throw Error('Drag requested mouse lock');
                  mouseLookDragged=false;
                  click();
                  if(testLockRequests!==1||document.pointerLockElement!==canvas||!mouseLookLocked)throw Error('Indoor click did not lock');
                  Object.assign(goal,{yaw,pitch});
                  const move=new MouseEvent('mousemove',{bubbles:true});
                  Object.defineProperties(move,{movementX:{value:50},movementY:{value:30}});
                  canvas.dispatchEvent(move);
                  if(!near(yaw-goal.yaw,5.52)||!near(pitch-goal.pitch,2.952))throw Error('Indoor pointer lock gain changed');
                  escapeWalk();
                  if(document.pointerLockElement||mouseLookLocked||!visit)throw Error('Escape must unlock and stay inside');
                }finally{
                  canvas.setPointerCapture=capture;
                  if(document.pointerLockElement)document.exitPointerLock();
                  Object.assign(goal,{yaw,pitch});Object.assign(camera,{yaw,pitch});redraw();
                }
                return true;
              };true
              """)
        }
        // Switch through each version's actual visible control.
        _ = try await evaluate("""
          window.testStyle = style => {
            const realistic = style === 'realistic';
            if (realisticStyle === realistic) return;
            const button = $('renderStyle')?.querySelector('button[data-style="'+style+'"]') || styleToggle;
            if (!button || button.disabled) throw new Error('Unavailable style: '+style);
            button.click();
          };
          window.testSeason = (CITY.seasons || []).find(s => s.id === 'summer')?.id || CITY.seasons?.[0]?.id;
          true
          """)
        let landmarks = !street ? [] : try await evaluate("""
          new Function(profileConfig()+engine+`
            setSeason(window.testSeason);
            const landmarks = models.filter(model => model.buildingIds?.length);
            const names = LANDMARK_LIST.filter(item => item.ids?.length).map(({name,ids}) => {
              const items = landmarks.filter(model => ids.includes(model.buildingIds[0]));
              if (!items.length) throw new Error('Missing landmark '+name);
              for (const yaw of [-180,-120,-60,0,60,120,170]) {
                setCam(yaw,yaw===170 ? 71 : 34);
                for (const item of items) {
                  const svg=item.draw();
                  if (!svg || /NaN|Infinity/.test(svg)) throw new Error('Invalid landmark '+name+' at '+yaw);
                }
              }
              return name;
            });
            return names;
          `)()
          """) as? [String] ?? []
        if !landmarks.isEmpty { print("Landmarks rendered at seven angles: \(landmarks.joined(separator: ", "))") }
        let cameraMatches="""
          !canShowBuildingOutline() || interiorOverlay.key?.split(',').slice(2,8).map(Number).every((value,i)=>
            Math.abs(value-[goal.yaw,goal.pitch,goal.x,goal.y,goal.z,goal.zoom][i])<.005)
          """
        let views = (try await evaluate("['iso',...(CITY.views||[]).map(view=>view.id),'bird']")) as? [String] ?? ["iso","bird"]
        let hillside = (try await evaluate("['ladder','lanes','falls'].find(id=>cameras[id]) || CITY.views?.[0]?.id || 'iso'")) as? String ?? "iso"
        for view in views {
            _ = try await evaluate("window.testSeq=shown;if(window.testSeason)selectSeason(window.testSeason);setView('\(view)');setPlay(false);camera={...goal};redraw();true")
            try await wait("\(view) render", "shown>window.testSeq && $('loading').hidden && (\(cameraMatches))")
            try await snapshot(view)
        }

        if hasStyles {
            _ = try await evaluate("window.testSeq=shown;testStyle('illustration');setView('\(hillside)');setPlay(false);camera={...goal};redraw();true")
            try await wait("illustrated terrain", "shown>window.testSeq && !realisticStyle && $('loading').hidden && (\(cameraMatches))")
            try await snapshot("hillside-illustration")
            _ = try await evaluate("window.testSeq=shown;testStyle('realistic');setView('\(hillside)');setPlay(false);camera={...goal};redraw();true")
            try await wait("return to realistic", "shown>window.testSeq && realisticStyle && $('loading').hidden && (\(cameraMatches))")
        }
        var walkthroughs: [String] = []
        for illustrated in hasRooms ? [false, true] : [] {
            let style = illustrated ? "illustration" : "realistic"
            let condition = illustrated ? "!realisticStyle" : "realisticStyle"
            _ = try await evaluate("window.testLockRequests=0;true")
            var room = ""
            for view in ["iso"] + views.filter({$0 != "iso" && $0 != "bird"}) {
                _ = try await evaluate("window.testSeq=shown;testStyle('\(style)');setView('\(view)');setPlay(false);camera={...goal};redraw();true")
                try await wait("hit targets in \(style)", "shown>window.testSeq && \(condition) && canSelectBuilding() && (\(cameraMatches))")
                room = try await evaluate("""
              (() => {
                const rect = canvas.getBoundingClientRect();
                for(let y=15;y<rect.height-15;y+=5) for(let x=15;x<rect.width-15;x+=5){
                  const entry = interiorOverlay.entryAt(x,y);
                  if(!entry) continue;
                  window.testSeq=shown;window.testRoom=entry.id;
                  canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:rect.left+x,clientY:rect.top+y}));
                  if(visit) return entry.id;
                }
                return '';
              })()
              """) as! String
                if !room.isEmpty { break }
            }
            guard !room.isEmpty else { print("No reachable room in \(style)");exit(2) }
            try await wait("interior in \(style)", "shown>window.testSeq && visit?.layout.id===window.testRoom && firstPerson && $('loading').hidden")
            _ = try await evaluate("checkIndoorMouse()")
            print("Verified click-to-lock, indoor mouse gain and Escape in \(style)")
            try await snapshot("interior-"+style)
            _ = try await evaluate("window.testSeq=shown;indoorButton.click();true")
            try await wait("return from interior in \(style)", "shown>window.testSeq && !visit && !firstPerson && !!interiorOverlay.key")
            walkthroughs.append(style+" "+room)
        }
        if !walkthroughs.isEmpty { print("Entrances tested: \(walkthroughs.joined(separator: ", "))") }
        if try await evaluate("Boolean($('roomGalleryData'))") as? Bool == true {
            let count = try await evaluate("JSON.parse(($('roomTourData')||$('roomGalleryData')).textContent).length") as! Int
            let expected = try await evaluate("Math.min(8, new Set(interiorEntries.map(entry=>entry.id)).size)") as! Int
            guard count == expected else { print("Expected \(expected) room cards, found \(count)"); exit(2) }
            if count == 0 {
                guard try await evaluate("$('roomGallery').hidden && !$('roomCards').children.length") as? Bool == true else {
                    print("Empty indoor gallery occupies space"); exit(2)
                }
            }
            for style in count > 0 ? ["realistic", "illustration"] : [] {
                let renderedStyle = style == "realistic" ? "realisticStyle" : "!realisticStyle"
                _ = try await evaluate("window.testSeq=shown;setPlay(false);testStyle('\(style)');setView('iso');camera={...goal};redraw();true")
                try await wait("decoded room photos in \(style)", """
                  shown>window.testSeq && $('loading').hidden && !transitionPending && (\(cameraMatches)) &&
                  \(renderedStyle) && !$('roomGallery').hidden && $('roomCards').children.length === \(count) &&
                  [...$('roomCards').querySelectorAll('img')].filter(img =>
                    img.complete && img.naturalWidth >= 160 && img.naturalHeight >= 90).length === \(count)
                  """)
                // Compare decoded pixels so a re-encoded copy of the other medium fails.
                let genuine = try await evaluate("""
                  (() => {
                    const records=JSON.parse(($('roomTourData')||$('roomGalleryData')).textContent);
                    const cards=[...$('roomCards').children];
                    const sample=document.createElement('canvas');
                    sample.width=32; sample.height=18;
                    const ctx=sample.getContext('2d',{willReadFrequently:true});
                    window.testPrints ||= new Map();
                    return new Set(records.map(r=>r.id)).size===records.length && cards.every((card,i)=>{
                      const room=records[i], image=card.querySelector('img');
                      if(card.dataset.roomId!==room.id || !entranceById.has(room.id) || !card.getAttribute('aria-label')) return false;
                      ctx.drawImage(image,0,0,32,18);
                      const pixels=ctx.getImageData(0,0,32,18).data;
                      let hash=2166136261,min=765,max=0;
                      for(let i=0;i<pixels.length;i+=4){
                        const intensity=pixels[i]+pixels[i+1]+pixels[i+2];
                        min=Math.min(min,intensity); max=Math.max(max,intensity);
                        for(let c=0;c<3;c++) hash=Math.imul(hash^pixels[i+c],16777619);
                      }
                      if(max-min<12 || testPrints.get(room.id)===hash) return false;
                      testPrints.set(room.id,hash); return true;
                    });
                  })()
                  """)
                guard genuine as? Bool == true else { print("Invalid or unchanged room photographs in \(style)"); exit(2) }
                try await snapshot("gallery-"+style)
                for index in 0..<count {
                    _ = try await evaluate("""
                      window.testPhoto=JSON.parse(($('roomTourData')||$('roomGalleryData')).textContent)[\(index)];
                      window.testSeq=shown;window.testLockRequests=0; $('roomCards').children[\(index)].click();
                      // In the current viewer, the style switch lives in the adjustment panel.
                      if ($('adjustment').contains($('renderStyle')) && $('adjustment').hidden) $('adjust').click();
                      true
                      """)
                    try await wait("room photo \(index + 1) in \(style)", """
                      shown>window.testSeq && firstPerson && !transitionPending && $('loading').hidden &&
                      \(renderedStyle) && visit?.layout.id===testPhoto.id && $('roomGallery').hidden &&
                      $('renderStyle').getClientRects().length && Math.hypot(walkMode.player.p[0]-testPhoto.at[0],
                        walkMode.player.p[1]-testPhoto.at[1])<.01 &&
                      Math.abs((camera.yaw-testPhoto.yaw+540)%360-180)<.1 && Math.abs(camera.pitch-testPhoto.pitch)<.1
                      """)
                    guard try await evaluate("!testLockRequests && !document.pointerLockElement") as? Bool == true else {
                        print("Room photo locked the mouse on entry"); exit(2)
                    }
                    if index == 0 {
                        let other = style == "realistic" ? "illustration" : "realistic"
                        for medium in [other, style] {
                            _ = try await evaluate("window.testSeq=shown;testStyle('\(medium)');true")
                            let selected = medium == "realistic" ? "realisticStyle" : "!realisticStyle"
                            try await wait("switch style inside the photographed room", """
                              shown>window.testSeq && $('loading').hidden && \(selected) &&
                              visit?.layout.id===testPhoto.id && Math.hypot(walkMode.player.p[0]-testPhoto.at[0],
                                walkMode.player.p[1]-testPhoto.at[1])<.01
                              """)
                        }
                    }
                    _ = try await evaluate("window.testSeq=shown; if (!$('adjustment').hidden) $('adjust').click(); indoorButton.click();true")
                    try await wait("return to room photos", "shown>window.testSeq && !visit && !transitionPending && !$('roomGallery').hidden")
                }
                print("Verified \(count) photographs, room IDs and matching entry poses in \(style)")
            }
        }
        let report=try await evaluate("""
          JSON.stringify({title:document.title, protocol:location.protocol, elevation:CITY.groundElevation,
            size:META.size, indoorLayouts:interiorEntries.length, testedRoom:window.testRoom, renderedFrames:shown,
            networkResources:performance.getEntriesByType('resource').filter(r=>/^https?:/.test(r.name)).length,
            errors:window.testErrors,warnings:window.testWarnings})
          """) as! String
        print(report)
        let checked=try JSONSerialization.jsonObject(with:Data(report.utf8)) as! [String:Any]
        guard checked["networkResources"] as? Int == 0 && (checked["errors"] as? [String])?.isEmpty == true && (checked["warnings"] as? [String])?.isEmpty == true else {exit(2)}
    }
}
