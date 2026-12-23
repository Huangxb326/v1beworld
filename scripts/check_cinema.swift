// Exercise the exported file, including the actual WebGL/Canvas rendering path.
// swiftc -parse-as-library scripts/check_cinema.swift -o check-cinema
// check-cinema OUT [--pair|--views|--full|--atlas|--titles] [--flow] [--motion] [--live] [--reduced] FILE ...
// check-cinema OUT --screening INDEX.html
// check-cinema OUT --shelf ROOM_INDEX.html
// check-cinema OUT --rooms [--every|--card=N] [--walk] [--weather] [--phone] [--plan] [--map-check] [--link] [--route] FILE ...
import AppKit
import WebKit

@main struct CinemaCheck {
    @MainActor static func main() async throws {
        let args = CommandLine.arguments
        let inputs = args.dropFirst(2).filter { !$0.hasPrefix("--") }
        guard !inputs.isEmpty else { print("Usage: check-cinema OUT [--pair|--views|--full|--atlas|--screening] [--flow] [--motion] [--main] [--reduced] FILE ..."); exit(2) }
        let out = URL(fileURLWithPath: args[1], isDirectory:true)
        let ruleFolder = out.appendingPathComponent("rules")
        try FileManager.default.createDirectory(at:ruleFolder, withIntermediateDirectories:true)
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let store = WKContentRuleListStore(url:ruleFolder)!
        let rules = try await store.compileContentRuleList(forIdentifier:"OfflineCinema",encodedContentRuleList:
            #"[{"trigger":{"url-filter":"^http"},"action":{"type":"block"}}]"#)
        let rect = NSRect(x:0,y:0,width:1366,height:844)
        let window = NSWindow(contentRect:rect, styleMask:[.titled], backing:.buffered, defer:false)
        window.makeKeyAndOrderFront(nil)
        for file in inputs {
            let url = URL(fileURLWithPath:file)
            let target = out.appendingPathComponent(url.deletingPathExtension().lastPathComponent)
            try FileManager.default.createDirectory(at:target, withIntermediateDirectories:true)
            let cfg = WKWebViewConfiguration()
            cfg.websiteDataStore = .nonPersistent()
            cfg.userContentController.add(rules!)
            cfg.userContentController.addUserScript(WKUserScript(source:"""
            window.issues=[];
            console.error=console.warn=(...a)=>issues.push(a.join(' '));
            addEventListener('error',e=>issues.push(e.message+' @ '+e.lineno));
            addEventListener('unhandledrejection',e=>issues.push(String(e.reason)));
            Object.defineProperty(document,'hidden',{value:false,configurable:true});
            // An unattended WKWebView may suspend requestAnimationFrame. For
            // wall-clock playback use one native pulse, never duplicate tick().
            if(\(args.contains("--live") || args.contains("--walk"))){
              const request=window.requestAnimationFrame.bind(window);
              window.requestAnimationFrame=fn=>fn.name==='tick'?0:request(fn);
            }
            if(\(args.contains("--reduced"))){
              const query=window.matchMedia.bind(window);
              window.matchMedia=q=>query(q.includes('prefers-reduced-motion')?'all':q);
            }
            if(\(args.contains("--main"))){
              Object.defineProperty(window,'Worker',{value:undefined});
              Object.defineProperty(window,'OffscreenCanvas',{value:undefined});
            }
            """,injectionTime:.atDocumentStart,forMainFrameOnly:true))
            window.setContentSize(args.contains("--phone") ? NSSize(width:390,height:798) : rect.size)
            let web = WKWebView(frame:rect, configuration:cfg)
            window.contentView = web
            web.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
            func ev(_ js:String) async throws -> Any { try await web.evaluateJavaScript(js) as Any }
            func wait(_ condition:String) async throws {
                for _ in 0...240 {
                    let result = try? await ev("""
                      if(typeof tick==='function' && typeof shown==='number') tick(performance.now());
                      Boolean(\(condition))
                      """)
                    if result as? Bool == true { return }
                    try await Task.sleep(for:.milliseconds(125))
                }
                let state = try? await ev("""
                  JSON.stringify({issues:issues.slice(0,6),title:document.title,loaded:document.readyState,
                    frame:(()=>{try{return shown}catch{return null}})(),previous:window.lastShown,
                    viewport:[innerWidth,innerHeight],loading:document.getElementById('loading')?.hidden===false,
                    pendingImages:[...document.querySelectorAll('#roomCards img,#views img')].filter(i=>!i.naturalWidth).length})
                  """)
                print("Timeout",url.lastPathComponent,condition,state ?? "")
                exit(2)
            }
            var reports = [String]()
            func save(_ name:String) async throws {
                let config = WKSnapshotConfiguration()
                let width=name.contains("sample-") ? min(web.bounds.width,552) : web.bounds.width
                config.snapshotWidth = NSNumber(value:width/window.backingScaleFactor)
                let image = try await web.takeSnapshot(configuration:config)
                let png = NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!
                try png.write(to:target.appendingPathComponent(name+".png"))
            }
            if args.contains("--shelf") {
                func shelfShot(_ name:String) async throws {
                    // Wait for decoded images and button transitions to reach the compositor.
                    _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                    try await Task.sleep(for:.milliseconds(150))
                    try await save(name)
                }
                let loaded = "document.getElementById('hero')?.complete && document.getElementById('hero').naturalWidth>0 && document.querySelectorAll('#cards img').length>0 && [...document.querySelectorAll('#cards img')].every(i=>i.complete&&i.naturalWidth===320)&&document.documentElement.scrollWidth<=innerWidth+1&&!issues.length"
                try await wait(loaded)
                try await shelfShot("desktop")
                let count=try await ev("cards.length") as! Int
                if try await ev("!$('proofJump').hidden && !$('trailJump').hidden") as? Bool == true {
                    _ = try await ev("$('proofJump').click();true")
                    try await wait("Number($('example').value)===selected && !issues.length")
                    _ = try await ev("$('trailJump').click();true")
                    try await wait("step===0 && $('launch').href===$('trailLaunch').href && !issues.length")
                    _ = try await ev("scrollTo(0,0);true")
                }
                if try await ev("!!cards[0].prior") as? Bool == true {
                    _ = try await ev("$('past').click();true")
                    try await wait("$('past').getAttribute('aria-pressed')==='true' && $('hero').complete && $('hero').naturalWidth>0")
                    try await shelfShot("original")
                    _ = try await ev("$('latest').click();$('next').click();true")
                    try await wait("$('hero').complete && $('hero').naturalWidth>0 && selected===Math.min(1,cards.length-1)")
                }
                _ = try await ev("$('shelf').scrollIntoView();true")
                try await shelfShot("shelf")
                if try await ev("fixed.length>0") as? Bool == true {
                    _ = try await ev("$('compare').scrollIntoView();true")
                    try await wait("$('before').complete&&$('after').complete&&$('before').naturalWidth>0&&$('after').naturalWidth>0")
                    try await shelfShot("same-view")
                    for n in 0...2 {
                        _ = try await ev("""
                          $('chapters').children[\(n)].click();
                          $('medium').children[\(n%2)].click();$('angle').children[\(n%2)].click();
                          $('split').value=57;$('split').dispatchEvent(new Event('input'));true
                          """)
                        try await wait("phase===\(n+1) && $('before').complete && $('after').complete && $('after').naturalWidth && $('proof').style.getPropertyValue('--split')==='57%'")
                    }
                    _ = try await ev("$('showRoom').click();true")
                }
                if try await ev("trails.length > 0") as? Bool == true {
                    _ = try await ev("$('journey').scrollIntoView();true")
                    for n in 0..<4 {
                        _ = try await ev("$('trailSteps').children[\(n)].click();true")
                        try await wait("step===\(n) && $('trailImage').complete && $('trailImage').naturalWidth>0 && !issues.length")
                        if n == 1 { try await shelfShot("walk") }
                    }
                    _ = try await ev("""
                      $('pathSelect').selectedIndex=trails.length-1;
                      $('pathSelect').dispatchEvent(new Event('change'));true
                      """)
                    try await wait("""
                      $('trailImage').complete && $('trailImage').naturalWidth>0 && !issues.length
                      && new URL($('trailLaunch').href).searchParams.get('room')===trails.at(-1).room
                      """)
                }
                _ = try await ev("""
                  if($('islands')&&!$('islands').hidden){
                    $('clear').click();$('islands').click();
                    if(!results.length||results.some(i=>!cards[i].stops))throw Error('Open room filter mismatch');
                    $('clear').click();
                  }
                  $('category').selectedIndex=1;
                  $('category').dispatchEvent(new Event('change'));
                  if(!results.length||results.some(i=>cards[i].category!==$('category').value))throw Error('Category mismatch');
                  $('search').value='__no_matching_place__';$('search').dispatchEvent(new Event('input'));
                  if($('empty').hidden||results.length)throw Error('Search mismatch');
                  $('clear').click();if(results.length!==cards.length)throw Error('Reset failed');
                  if(!$('forward').disabled)$('forward').click();
                  $('cards').firstElementChild.click();true
                  """)
                window.setContentSize(NSSize(width:390,height:798))
                try await wait("innerWidth===390 && "+loaded)
                try await shelfShot("phone")
                _ = try await ev("$('shelf').scrollIntoView();true")
                try await shelfShot("phone-grid")
                _ = try await ev("scrollTo(0,0);$('launch').click();true")
                try await wait("""
                  typeof firstPerson==='boolean' && firstPerson && visit?.layout.id===params.get('room')
                  && !transitionPending && edition==='zh-Hans' && !issues.length
                  """)
                _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                try await wait("!$('roomPlan').hidden && $('roomPlan').querySelector('span:last-child').textContent.length>0")
                try await save("room")
                web.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
                try await wait(loaded)
                if try await ev("places.some(p=>p.rooms.length>p.count)") as? Bool == true {
                    _ = try await ev("""
                     const fullStreet=places.findIndex(p=>p.rooms.length>p.count);
                     $('doorPlaces').value=String(fullStreet);updateDoors();
                     const secondary=places[fullStreet].rooms.findIndex(
                       r=>!cards.some(c=>c.world===fullStreet&&r.id===c.id));
                     $('allLinks').children[secondary].click();true
                    """)
                    try await wait("""
                     typeof firstPerson==='boolean' && firstPerson && !transitionPending && !issues.length &&
                     visit?.layout.id===params.get('room') && !roomTiles.some(t=>t.room.id===visit.layout.id)
                    """)
                    _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                    try await save("threshold")
                }
                print("Verified shelf, local links, filters, comparisons, phone and first person",count)
                window.contentView=nil
                continue
            }
            if args.contains("--screening") {
                try await wait("document.getElementById('frame')?.naturalWidth>0 && $('shelf').children.length>0")
                let count = try await ev("entries.length") as! Int
                try await save("desktop")
                if try await ev("!!entries[index].program") as? Bool == true {
                    _ = try await ev("$('watch').click();true")
                    try await wait("typeof cinema!=='undefined' && cinema.touring && cinema.cue?.kind==='overview' && shown>0 && !issues.length")
                    _ = try await ev("setPlay(false);true")
                    try await save("movie")
                    web.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
                    try await wait("document.getElementById('frame')?.naturalWidth>0 && $('shelf').children.length>0")
                }
                if try await ev("!$('compare').hidden") as? Bool == true {
                    _ = try await ev("$('compare').dispatchEvent(new KeyboardEvent('keydown',{key:' '}));true")
                    try await wait("!$('prior').hidden && $('prior').naturalWidth>0 && !issues.length")
                    try await save("comparison")
                    _ = try await ev("$('compare').dispatchEvent(new KeyboardEvent('keyup',{key:' '}));true")
                    try await wait("$('prior').hidden")
                }
                for i in 0..<(try await ev("labels.length") as! Int) {
                    _ = try await ev("$('versions').children[\(i)].click();true")
                    try await wait("edition===\(i) && $('frame').naturalWidth>0 && !issues.length")
                }
                if try await ev("!!$('strip')?.children.length") as? Bool == true {
                    try await wait("[...$('strip').querySelectorAll('img')].every(img=>img.naturalWidth>0)")
                    _ = try await ev("$('strip').lastElementChild.click();true")
                    try await wait("!!entries[index].states[look].cue && $('frame').naturalWidth>0 && !issues.length")
                    _ = try await ev("$('sequence').scrollIntoView({block:'center'});true")
                    try await Task.sleep(for:.milliseconds(150))
                    try await save("sequence")
                    _ = try await ev("window.scrollTo(0,0);$('sky').firstElementChild.click();true")
                }
                _ = try await ev("""
                  $('shelf').querySelectorAll('img').forEach(i=>i.loading='eager');
                  $('needle').value=entries[0].id;filter();true
                  """)
                try await wait("!$('shelf').firstElementChild.hidden && [...$('shelf').querySelectorAll('img')].every(i=>i.naturalWidth>0)")
                _ = try await ev("$('needle').value='';$('filters').children[2].click();true")
                try await wait("entries.every((e,i)=>$('shelf').children[i].hidden!==e.nature)")
                _ = try await ev("$('filters').firstElementChild.click();choose(selected);$('next').click();$('prev').click();$('sky').lastElementChild.click();true")
                try await wait("index===selected && $('frame').naturalWidth>0")
                try await save("card")
                window.setContentSize(NSSize(width:390,height:798))
                _ = try await ev("$('sky').firstElementChild.click();true")
                try await wait("innerWidth===390 && document.documentElement.scrollWidth<=390 && $('frame').naturalWidth>0")
                try await save("phone")
                _ = try await ev("$('collection').scrollIntoView();true")
                try await Task.sleep(for:.milliseconds(250))
                try await save("grid")
                _ = try await ev("$('shelf').firstElementChild.click();true")
                try await wait("index===0 && !$('shelf').firstElementChild.hidden && $('frame').naturalWidth>0 && !issues.length")
                _ = try await ev("$('launch').click();true")
                try await wait("typeof cinema!=='undefined' && cinema.active && shown>0 && edition==='zh-Hans'")
                print("Verified screening room, \(count) scene thumbnails and offline launch")
                window.contentView=nil
                continue
            }
            // A resize observer and a worker can complete in either order.
            // Wait for the requested frame, not just the next frame.
            let ready = """
              (()=>{
                if(!W||!H||Math.abs(canvas.width*H-canvas.height*W)>Math.max(W,H))return false;
                if(typeof presentedFrame==='undefined')return true;
                const f=presentedFrame;
                if(!f||f.seq!==shown||f.generation!==generation||f.width!==W||f.height!==H||
                   canvas.width!==Math.round(W*f.dpr)||canvas.height!==Math.round(H*f.dpr))return false;
                const film=typeof cinema==='object'&&!!cinema?.active;
                return f.film===film&&(!film||(f.season===season&&
                  Object.keys(f.camera).every(k=>Math.abs(f.camera[k]-camera[k])<.0002)));
              })()
              """
            func shot(_ name:String, _ command:String, _ condition:String = "true") async throws {
                _ = try await ev("window.lastShown=shown;" + command + ";redraw();true")
                try await wait("shown>lastShown && $('loading').hidden && (\(condition)) && \(ready)")
                _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                try await Task.sleep(for:.milliseconds(65))
                let report = try await ev("""
                  (() => {
                    if(!(\(ready)))throw Error('Frame changed before capture');
                    const outside = Array.from(document.querySelectorAll('#cinema button:not([hidden]),#filmName,#filmRegion,#filmStory,#filmWeather')).filter(el=>{
                      if(el.closest('#filmWeather button'))return false; // horizontal scroll
                      const b=el.getBoundingClientRect();
                      return b.width && (b.left<-.5 || b.right>innerWidth+.5 || b.top<-.5 || b.bottom>innerHeight+.5);
                    }).map(el=>el.id);
                    const probe = document.createElement('canvas');
                    probe.width=96;probe.height=60;
                    const ctx=probe.getContext('2d');
                    ctx.drawImage(canvas,0,0,96,60);
                    const pixels=ctx.getImageData(0,0,96,60).data;
                    let covered=0, sum=0, diff=0, squares=0, hash=2166136261;
                    for(let i=0;i<pixels.length;i+=4){
                      if(pixels[i+3]<128)continue;
                      const value=(pixels[i]*.21+pixels[i+1]*.72+pixels[i+2]*.07);
                      sum+=value; squares+=value*value;covered++;
                      hash=Math.imul(hash^Math.round(value),16777619);
                      if(i%384)diff+=Math.abs(pixels[i+1]-pixels[i-3]);
                    }
                    const mean=sum/covered;
                    const copy=document.querySelector('#cinema.title-view .film-copy');
                    const bounds=copy?.getBoundingClientRect();
                    let titleCoverage=0,blocked=0,area=0;
                    if(bounds){
                      for(let y=0;y<60;y++)for(let x=0;x<96;x++){
                        const px=(x+.5)/96*W,py=(y+.5)/60*H;
                        if(px<bounds.left||px>bounds.right||py<bounds.top||py>bounds.bottom)continue;
                        if(pixels[4*(96*y+x)+3]>=160)blocked++;
                        area++;
                      }
                      if(area)titleCoverage=blocked/area;
                    }
                    return JSON.stringify({shot:'\(name)',locale:edition,season,view,camera,hash,
                      viewport:[W,H],pixels:[canvas.width,canvas.height],frame:shown,generation,
                      titleCoverage,cue:typeof cinema==='object'?cinema?.cue:undefined,
                      comparison:typeof cinema==='object'?cinema?.comparison:undefined,
                      active:typeof cinema==='object'&&!!cinema?.active,playing,workers:workers.length,
                      fill:covered/(96*60),mean,contrast:Math.sqrt(squares/covered-mean*mean),edge:diff/covered,
                      network:performance.getEntriesByType('resource').filter(r=>/^https?:/.test(r.name)).length,
                      issues,outside});
                  })()
                  """) as! String
                reports.append(report)
                try await save(name)
                if name=="clean" {
                    let jpg = try await ev("""
                      (()=>{
                        const c=document.createElement('canvas'),ctx=c.getContext('2d');
                        c.width=612;c.height=Math.round(612*canvas.height/canvas.width);
                        ctx.fillStyle='#253135';ctx.fillRect(0,0,c.width,c.height);
                        ctx.drawImage(canvas,0,0,c.width,c.height);
                        return c.toDataURL('image/jpeg',.82).split(',')[1];
                      })()
                      """) as! String
                    try Data(base64Encoded:jpg)!.write(to:target.appendingPathComponent("cover.jpg"))
                }
                let results = try JSONSerialization.jsonObject(with:Data(report.utf8)) as! [String:Any]
                guard results["network"] as? Int == 0, (results["issues"] as? [String])?.isEmpty == true,
                      (results["outside"] as? [String])?.isEmpty == true,
                      (results["contrast"] as? Double ?? 0)>1 else { print("Failed",url.lastPathComponent,report);exit(2) }
            }
            func postcard(_ name:String) async throws {
                try await shot(name,"$('filmPhoto').click()",
                  "$('photoDialog').open && !playing && $('photoDownload').href.startsWith('blob:')")
                _ = try await ev("""
                  window.exported=new Image();
                  exported.src=$('photoDownload').href;true
                  """)
                try await wait("exported.naturalWidth===$('photoCard').width && exported.naturalHeight>canvas.height")
                let png = try await ev("$('photoCard').toDataURL('image/png').split(',')[1]") as! String
                try Data(base64Encoded:png)!.write(to:target.appendingPathComponent(name+"-export.png"))
                _ = try await ev("$('photoClose').click();true")
                try await wait("!$('photoDialog').open && !$('photoDownload').hasAttribute('href')")
            }
            // Advance actual compiled cues. Hold the simulation clock during
            // each still and wait for precisely the displayed worker generation.
            func advance() async throws {
                _ = try await ev("""
                  window.lastShown=shown;
                  setPlay(true);cinema.frame(cinema.cue.seconds-cinema.cue.position+.001);setPlay(false);
                  redraw();true
                  """)
                try await wait("shown>lastShown && !$('filmPhoto').disabled && (\(ready))")
            }
            func playThrough(_ portrait:Bool) async throws {
                let prefix=portrait ? "vertical-" : ""
                let motion=args.contains("--motion")
                try await shot(prefix+"establish","window.startSky=season;window.startLens=JSON.stringify(camera);$('filmTour').click();setPlay(false)",
                    "cinema.touring && cinema.cue.kind==='overview' && !$('filmPhoto').disabled && !playing && !$('filmProgress').hidden")
                let count=try await ev("cinema.cue.count") as! Int
                var seenLead=false
                for step in 1..<count {
                    try await advance()
                    if try await ev("!cinema.touring") as? Bool == true {
                        try await wait("cinema.comparison?.keep===false && \(step)===\(count)-1")
                        break
                    }
                    let kind=try await ev("cinema.cue.kind") as! String
                    let item=try await ev("cinema.cue.shot") as! Int
                    let lead=item==0 && kind != "reprise"
                    let change=kind=="reprise"
                    let id=prefix+"sample-\(step)"
                    let initial="window.initialPose=JSON.stringify(camera)"
                    let check="cinema.touring && cinema.cue.step===\(step) && !playing"
                    if motion && !change {
                        try await shot(id+"-in",initial,check)
                    }else{
                        _ = try await ev(initial+";true")
                    }
                    if change {
                        try await shot(prefix+"reprise","","\(check) && season!==startSky && cinema.comparison?.keep===true")
                    }else{
                        let middle=lead ? "arc" : item==1 ? "cutaway" : id+"-mid"
                        try await shot(middle.hasPrefix(id) ? middle : prefix+middle,
                            "setPlay(true);cinema.frame(cinema.cue.seconds*.5);setPlay(false)",
                            "\(check) && (smallerMotion ? initialPose===JSON.stringify(camera) : initialPose!==JSON.stringify(camera))")
                        if lead {
                            seenLead=true
                            if !portrait {try await postcard("postcard")}
                        }
                    }
                    if motion {
                        try await shot(id+"-out",
                            "setPlay(true);cinema.frame(cinema.cue.seconds*.97-cinema.cue.position);setPlay(false)",
                            "\(check) && (!smallerMotion || initialPose===JSON.stringify(camera))")
                    }
                }
                guard seenLead else { print("Film never showed its subject",file);exit(2) }
                if try await ev("cinema.touring") as? Bool == true {try await advance()}
                try await wait("!cinema.touring && season===startSky && cinema.index===0 && JSON.stringify(camera)===startLens && $('filmProgress').hidden")
                let result=try await ev("JSON.stringify({count:\(count),comparison:cinema.comparison})") as! String
                try Data(result.utf8).write(to:target.appendingPathComponent(prefix+"sequence.json"))
            }
            try await wait("typeof shown==='number' && shown>0 && $('loading').hidden")
            if args.contains("--rooms") {
                guard try await ev("Boolean(interiorEntries.length)") as? Bool == true else {
                    print(url.lastPathComponent, "no interiors")
                    window.contentView=nil
                    continue
                }
                if args.contains("--link") {
                    let encoded = try await ev("encodeURIComponent(roomTiles[0].room.id)") as! String
                    _ = try await ev("location.replace('?lang=zh-Hans&room=\(encoded)');true")
                    try await wait("""
                      location.search.includes('room=') && !cinema?.active && firstPerson &&
                      visit?.layout.id===roomTiles[0].room.id && !transitionPending && shown>0 &&
                      edition==='zh-Hans' && !issues.length && !$('roomPlan').hidden
                      """)
                    _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                    try await save("linked")
                    _ = try await ev("indoorButton.click();true")
                    try await wait("!visit && !firstPerson && !transitionPending && !roomGallery.hidden && canSelectBuilding()")
                }
                _ = try await ev("""
                 if(typeof cinema!=='undefined')cinema?.leave();
                 showEdition('zh-Hans');setPlay(false);time=2;
                 window.checkRoomImages=()=>roomTiles.every(t=>t.image.complete&&t.image.naturalWidth===320);
                 window.copyCanvas=(src,w)=>{
                    const c=document.createElement('canvas');
                    c.width=w;c.height=Math.round(w*src.height/src.width);
                    c.getContext('2d').drawImage(src,0,0,w,c.height);
                    return c.toDataURL('image/png').split(',')[1];
                 };
                 true
                 """)
                try await wait("!roomGallery.hidden && checkRoomImages() && canSelectBuilding() && !issues.length")
                func capture(_ name:String, _ source:String) async throws {
                    let image = try await ev(source) as! String
                    try Data(base64Encoded:image)!.write(to:target.appendingPathComponent(name+".png"))
                }
                let count = try await ev("roomTiles.length") as! Int
                for i in 0..<count {
                    let image = try await ev("roomTiles[\(i)].image.src.split(',')[1]") as! String
                    try Data(base64Encoded:image)!.write(to:target.appendingPathComponent("card-\(i).jpg"))
                }
                var visits = [String]()
                let first = args.first(where: {$0.hasPrefix("--card=")}).flatMap {Int($0.dropFirst(7))} ?? 0
                guard first>=0, first<count else {print("Card outside room gallery", first); exit(2)}
                let checks = args.contains("--every") ? count-first : 1
                if args.contains("--route") {
                    // Approach the real door from the street, then follow the same
                    // path as the plan. followTo checks every 7.5 cm substep.
                    _ = try await ev("""
                      window.testEntry=entranceById.get(roomTiles[\(first)].room.id);
                      toggleWalk();
                      walkMode.relocate(testEntry.door.outside,testEntry.door.normal.map(x=>-x));
                      updateEntrance();indoorButton.click();true
                      """)
                    try await wait("""
                      visit?.layout.id===testEntry.id && firstPerson && !transitionPending &&
                      !$('roomPlan').hidden && $('roomPlan').querySelector('span:last-child').textContent.length>0
                      """)
                    _ = try await ev("document.getAnimations().forEach(a=>a.finish());true")
                    try await save("door")
                    let path = try await ev("""
                      const start=visit.layout.door.inside;
                      const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
                      if(distance(walkMode.player.p,start)>.001)throw Error('Door mismatch');
                      const options=[...visit.layout.windowGoals].sort((a,b)=>distance(a,start)-distance(b,start));
                      const windowGoal=options.find(p=>distance(p,start)>1)||options[0];
                      window.travel=windowGoal?walkMode.routeTo(windowGoal):[start];
                      if(!travel.length)throw Error('No route from door');
                      window.stride=(points)=>{
                        window.prior=shown;
                        for(const next of points){
                          if(!walkMode.followTo(...next))throw Error('Route failed '+next);
                        }
                        const [a,b]=walkMode.player.d;
                        goal.yaw=camera.yaw=Math.atan2(-b,-a)*180/Math.PI;
                        generation++;redraw();return true;
                      };
                      if(windowGoal){
                        const button=$('roomPlan').querySelector('.plan-route');
                        for(let i=0;i<3 && button.querySelector('span').textContent!==roomWords[edition].light;i++)button.click();
                      }
                      JSON.stringify({id:testEntry.id,points:travel})
                      """) as! String
                    try Data(path.utf8).write(to:target.appendingPathComponent("route.json"))
                    _ = try await ev("stride(travel.slice(1))")
                    try await wait("""
                      shown>prior && (travel.length<2 ||
                      $('roomPlan').querySelector('span:last-child').textContent===roomWords[edition].here)
                      """)
                    try await save("window")
                    _ = try await ev("stride([...travel].reverse().slice(1))")
                    try await wait("shown>prior && !transitionPending")
                    _ = try await ev("interactWithEntrance();true")
                    try await wait("!visit && !transitionPending && walkMode.player && $('roomPlan').hidden")
                    _ = try await ev("leaveWalk();true")
                    try await wait("!walkMode.player&&!roomGallery.hidden&&canSelectBuilding()")
                }
                if args.contains("--walk") {
                    // Two displayed frames can straddle a corner. Keep every collision
                    // substep as well, so a replay need not cut across the corner.
                    _ = try await ev("""
                      window.stepPath=[];
                      window.makeNavigation=indoorNavigation;
                      indoorNavigation=layout=>{
                        const nav=makeNavigation(layout),advance=nav.move;
                        if(advance)nav.move=(x,y,dx,dy)=>{
                          const p=advance(x,y,dx,dy);
                          if(!stepPath.length)stepPath.push([x,y]);
                          stepPath.push([...p]);
                          return p;
                        };
                        return nav;
                      };true
                      """)
                }
                for i in first..<(first+checks) {
                    _ = try await ev("""
                    window.prior=shown;window.ref=roomTiles[\(i)].room;
                    roomTiles[\(i)].button.click();true
                    """)
                    try await wait("""
                      shown>prior && firstPerson && !transitionPending && visit?.layout.id===ref.id &&
                      Math.hypot(...ref.at.map((v,i)=>v-walkMode.player.p[i]))<.002 &&
                      Math.abs(ref.yaw-camera.yaw)<.002 && Math.abs(ref.pitch-camera.pitch)<.002
                    """)
                    // Leaving the rail of room cards changes the stage width.
                    // A bitmap from just before the observer ran has the right
                    // camera, but the wrong aspect ratio for a paired capture.
                    try await wait("Math.abs(stage.clientWidth-W)<2 && Math.abs(stage.clientHeight-H)<2 && " + ready)
                    try await capture("arrival-\(i)", "copyCanvas(canvas,820)")
                    if args.contains("--map-check") || args.contains("--plan") {
                        try await wait("""
                          !$('planToggle').hidden && !$('roomPlan').hidden &&
                          $('roomPlan').querySelector('.plan-route span:last-child').textContent.length>0 &&
                          $('roomPlan').getBoundingClientRect().left>=$('viewName').getBoundingClientRect().right
                          """)
                        _ = try await ev("""
                          window.checkMarker=()=>{
                            const map=$('roomPlan').querySelector('canvas'),g=map.getContext('2d');
                            const pts=visit.layout.outline.flat(),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
                            const x=Math.min(...xs),y=Math.min(...ys);
                            const w=Math.max(...xs)-x,h=Math.max(...ys)-y;
                            const scale=Math.min((map.width-104)/w,(map.height-88)/h);
                            const [u,v]=walkMode.player.p;
                            const [r,b,c]=g.getImageData(map.width/2+(u-x-w/2)*scale,map.height/2-(v-y-h/2)*scale,1,1).data;
                            if(r>158||b<214||c<194)throw Error('Minimap marker misses player');
                            return true;
                          };
                          checkMarker()
                          """)
                    }
                    if args.contains("--plan") && i == first {
                        _ = try await ev("""
                          document.getAnimations().forEach(a=>a.finish());true
                          """)
                        try await wait("""
                          !$('planToggle').hidden && !$('roomPlan').hidden &&
                          $('roomPlan').querySelector('span:last-child').textContent.length>0 &&
                          document.documentElement.scrollWidth<=innerWidth+1 &&
                          $('roomPlan').getBoundingClientRect().left>=$('viewName').getBoundingClientRect().right
                          """)
                        try await save("plan")
                        _ = try await ev("""
                          const before=goal.yaw,pitch=goal.pitch;
                          const swipe=(type,delta)=>{
                            const id=93;
                            touches.set(id,{x:W*.1,y:H*.5});resetTouch();
                            canvas.onpointermove({pointerType:type,pointerId:id,clientX:W*.1+delta,clientY:H*.5});
                            const turn=before-goal.yaw;
                            touches.delete(id);resetTouch();goal.yaw=before;goal.pitch=pitch;
                            return turn;
                          };
                          if(phone && Math.abs(swipe('touch',W*2/3)-90)>1)throw Error('Narrow-screen swipe');
                          if(Math.abs(swipe('mouse',100)-16.2)>.01)throw Error('Mouse gain');
                          window.initialGoal=$('roomPlan').querySelector('span').textContent;
                          const mapKey=shift=>dispatchEvent(new KeyboardEvent('keydown',{key:'m',code:'KeyM',shiftKey:shift}));
                          mapKey(false);
                          if(!$('roomPlan').hidden)throw Error('Map did not close');
                          mapKey(false);
                          if($('roomPlan').hidden)throw Error('Map did not reopen');
                          $('roomPlan').querySelector('.plan-zoom').click();
                          if(!$('roomPlan').classList.contains('large'))throw Error('Map did not expand');
                          true
                          """)
                        try await wait("$('roomPlan').getBoundingClientRect().bottom < stage.getBoundingClientRect().bottom")
                        try await save("expanded")
                        _ = try await ev("""
                          $('roomPlan').querySelector('.plan-zoom').click();
                          dispatchEvent(new KeyboardEvent('keydown',{code:'KeyM',key:'M',shiftKey:true}));
                          showEdition('zh-Hant');showEdition('en');showEdition('zh-Hans');true
                          """)
                        try await wait("""
                          ($('roomPlan').querySelector('.plan-route').disabled ||
                          $('roomPlan').querySelector('span').textContent!==initialGoal)
                          && $('roomPlan').querySelector('span:last-child').textContent.length>0
                          """)
                    }
                    if args.contains("--walk") && i == first {
                        // Host pulses drive a single clock, with a held key and a turn.
                        _ = try await ev("""
                         indoorNavigation=makeNavigation;stepPath.length=0;
                         window.trace=[];window.saw=shown;window.t0=performance.now();window.steered=false;
                         window.navCheck=indoorNavigation(visit.layout);
                         window.pressWalk=down=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:'KeyW',key:'w'}));
                         window.pulseRoom=()=>{
                           const t=performance.now(),elapsed=t-t0;
                           if(elapsed>680&&!steered){goal.yaw+=46;steered=true}
                           if(elapsed>1280)pressWalk(false);
                           tick(t);
                           if(saw!==shown){
                             const p=walkMode.player.p;
                             if(!navCheck.canWalk(...p,...p))throw Error('Outside walkable floor');
                             trace.push([+elapsed.toFixed(1),...p,camera.yaw,shown]);saw=shown;
                           }
                           return elapsed;
                         };
                         pressWalk(true);true
                         """)
                        for _ in 0...240 {
                            if (try await ev("pulseRoom()") as! Double)>1780 {break}
                            try await Task.sleep(for:.milliseconds(11))
                        }
                        _ = try await ev("pressWalk(false);window.prior=shown;redraw();true")
                        try await wait("shown>prior && firstPerson && trace.length>1")
                        try await capture("turn", "copyCanvas(canvas,820)")
                        if args.contains("--plan") {
                            try await wait("!$('roomPlan').hidden && $('roomPlan').querySelector('span:last-child').textContent.length>0")
                            _ = try await ev("checkMarker()")
                            try await save("plan-turn")
                        }
                    }
                    if args.contains("--weather") && i == first {
                        _ = try await ev("""
                         window.prior=shown;
                         window.nextWeather=(SEASONS.find(s=>s.night)||SEASONS.find(s=>s.id!==season)||SEASONS[0]).id;
                         selectSeason(nextWeather);generation++;redraw();true
                         """)
                        try await wait("shown>prior && presentedFrame.season===nextWeather && visit && firstPerson")
                        try await capture("weather","copyCanvas(canvas,820)")
                        _ = try await ev("window.prior=shown;$('renderStyle').querySelector('[data-style=illustration]').click();redraw();true")
                        try await wait("shown>prior && !realisticStyle && firstPerson && visit?.layout.id===ref.id")
                        try await capture("illustration", "copyCanvas(canvas,820)")
                    }
                    let visit = try await ev("""
                      JSON.stringify({room:ref,season,style:realisticStyle,dimensions:[canvas.width,canvas.height],
                        walked:walkMode.player.walked,trace:\(i)===\(first)?window.trace:undefined,
                        steps:\(i)===\(first)?window.stepPath:undefined})
                      """) as! String
                    visits.append(visit)
                    _ = try await ev("window.prior=shown;indoorButton.click();true")
                    try await wait("shown>prior && !visit && !firstPerson && !transitionPending && !roomGallery.hidden && (!$('roomPlan')||$('roomPlan').hidden)")
                }
                let details = try await ev("JSON.stringify({cards:roomTiles.length,errors:issues,workers:workers.length,phone})") as! String
                let record = "{\"summary\":"+details+",\"visits\":["+visits.joined(separator:",")+"]}"
                try Data(record.utf8).write(to:target.appendingPathComponent("rooms.json"))
                guard try await ev("!issues.length") as? Bool == true else {print(details);exit(2)}
                print(url.lastPathComponent, count, "photographs,",checks,"visits");fflush(stdout)
                window.contentView=nil
                continue
            }
            if args.contains("--atlas") {
                // The atlas may be behind an immersive view that defers thumbnails until opened.
                try await shot("atlas", """
                    if(typeof cinema!=='undefined')cinema?.leave();
                    if($('atlasOpen')?.getClientRects().length)$('atlasOpen').click();
                    showEdition('zh-Hans');setPlay(false);camera={...goal}
                    """,
                    "[...document.querySelectorAll('#roomCards img,#views img')].every(img=>img.complete&&img.naturalWidth>0)")
            } else {
                try await shot("opening","showEdition('zh-Hans');setPlay(false);time=2;if(!cinema.active)$('filmOpen').click();cinema.select(0,true)", "cinema.active")
                if args.contains("--titles") {
                    for (label,w,h,lang) in [("establish",1366,844,"zh-Hans"),("portrait",390,798,"zh-Hant"),
                                                ("short",320,640,"en"),("tablet",960,624,"en"),("wide",844,390,"zh-Hans"),
                                                ("compact",568,320,"en"),("tablet-portrait",768,1024,"zh-Hans")] {
                        window.setContentSize(NSSize(width:w,height:h))
                        try await shot(label,"showEdition('\(lang)');if(!cinema.touring)$('filmTour').click();setPlay(false)",
                            "W===\(w)&&H===\(h)&&cinema.cue?.kind==='overview'")
                    }
                    window.setContentSize(args.contains("--phone") ? NSSize(width:390,height:798) : rect.size)
                    _ = try await ev("$('filmTour').click();showEdition('zh-Hans');true")
                    try await wait("!cinema.touring && W===1366 && !$('filmPhoto').disabled")
                }
                if args.contains("--live") {
                    _ = try await ev("""
                      window.live={start:performance.now(),from:shown,last:shown,at:performance.now(),timings:[],cuts:[],sky:season,original:camera.zoom};
                      function observeFrame(){
                        if(live.last!==shown){
                          const now=performance.now();
                          live.timings.push(now-live.at);live.at=now;live.last=shown;
                          const f=typeof presentedFrame!=='undefined'&&presentedFrame;
                          const key=cinema.index+'-'+(f?f.season:season);
                          if(live.cuts.at(-1)!==key)live.cuts.push(key);
                        }
                        if(!cinema.touring)live.done=performance.now();
                      }
                      $('filmTour').click();true
                      """)
                    let seconds = try await ev("read('directorData').shots.length*6+36") as! Int
                    let deadline=Date().addingTimeInterval(TimeInterval(seconds))
                    while Date()<deadline {
                        if try await ev("tick(performance.now());observeFrame();!!live.done") as? Bool == true {break}
                        try await Task.sleep(for:.milliseconds(16))
                    }
                    let log = try await ev("""
                      (()=>{
                        const times=live.timings.slice().sort((a,b)=>a-b);
                        const duration=(live.done-live.start)/1000;
                        return JSON.stringify({cuts:live.cuts,duration,presented:times.length,comparison:cinema.comparison,
                          p50:times[Math.floor(.5*times.length)],p95:times[Math.floor(.95*times.length)],
                          resumed:!cinema.touring && !playing && season===live.sky && Math.abs(camera.zoom-live.original)<.0001,issues});
                      })()
                      """) as! String
                    print(log)
                    try Data(log.utf8).write(to:target.appendingPathComponent("playback.json"))
                    try await wait("live.done && !cinema.touring && !playing && !issues.length && season===live.sky && live.cuts.length>=2")
                }
                if args.contains("--pair") && !args.contains("--full") && !args.contains("--views") {
                    try await shot("condition","$('filmWeather').lastElementChild?.click()","cinema.active")
                }
                if args.contains("--flow") {
                    try await playThrough(false)
                    _ = try await ev("$('filmTour').click();setPlay(false);true")
                    try await wait("cinema.touring && !$('filmPhoto').disabled")
                    _ = try await ev("zoomBy(1.1);true")
                    try await wait("!cinema.touring && $('filmSubject').textContent===labels.free")
                    _ = try await ev("cinema.select(0,true);true")
                }
                if args.contains("--full") || args.contains("--views") {
                    try await shot("second","$('filmNext').click();camera={...goal}", "cinema.index===1")
                    try await shot("condition","$('filmPrev').click();camera={...goal};$('filmWeather').lastElementChild?.click()",
                        "cinema.index===0&&(!conditionStates.size||season===$('filmWeather').lastElementChild.dataset.condition)")
                    if args.contains("--full") {
                        try await shot("model","$('filmPrev').click();camera={...goal}", "cinema.index===read('directorData').shots.length")
                    }
                    window.setContentSize(NSSize(width:390,height:798))
                    try await shot("phone","cinema.select(0,true);$('filmLang').click();$('filmWeather').firstElementChild?.click()",
                        "W===390&&edition==='zh-Hant'&&cinema.index===0")
                    if args.contains("--flow") {
                        try await postcard("mobile-card")
                        if args.contains("--motion") {try await playThrough(true)}
                    }
                    try await shot("phone-second","cinema.select(1,true)", "W===390&&cinema.index===1")
                }
                if args.contains("--full") {
                    window.setContentSize(NSSize(width:320,height:640))
                    try await shot("small","cinema.select(0,true);$('filmLang').click()","W===320&&edition==='en'")
                    window.setContentSize(args.contains("--phone") ? NSSize(width:390,height:798) : rect.size)
                    try await shot("clean","$('filmClean').click()", "W===1366&&document.body.classList.contains('film-clean')")
                    try await shot("atlas","$('filmRestore').click();$('filmAtlas').click()",
                        "!cinema.active && [...document.querySelectorAll('#roomCards img,#views img')].every(img=>img.complete&&img.naturalWidth>0)")
                    _ = try await ev("$('filmOpen').click();true")
                    try await wait("cinema.active && !document.body.classList.contains('film-clean') && !issues.length")
                }
            }
            try Data(("["+reports.joined(separator:",")+"]").utf8).write(to:target.appendingPathComponent("results.json"))
            print("Verified",url.lastPathComponent,reports.count,"shots")
            fflush(stdout)
            window.contentView = nil
        }
    }
}
