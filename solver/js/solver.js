const readyPromise = new Promise((resolve) => {
  markAsReady = () => {
    resolve();
  };
});
let table = null;
async function loadTable() {
    table = await new tb.ChunkedTable('./gsctest/tb_dtm/').init();
    markAsReady();
}
loadTable();
const WBD = 4; //board width
const HBD = 4; //board height
const board = document.getElementById("board");
const hands = document.getElementById("hands");
const record = document.getElementById("record");
const guessesText = document.getElementById("guessesText");
const scoreText = document.getElementById("scoreText");
const victoryEffect = document.getElementById("victory-effect");
const restartModal = document.getElementById("restartModal");
const restartTitle = document.getElementById("restartTitle");
const restartAsk = document.getElementById("restartAsk");
const restartYesBtn = document.getElementById("restartYes");
const restartNoBtn = document.getElementById("restartNo");
const statsTitle = document.getElementById("statsTitle");
const statsContent = document.getElementById("statsContent");
const helpTitle = document.getElementById("helpTitle");
const helpContent = document.getElementById("helpContent");
const VBGdiv = document.getElementById("VBGdiv");
const BLANK = "img/blank.png";
const DOT = "img/circle.png";
const FRAME = "img/frame.png";
let canselect = true;
let selected = null;
let candidates = [[null,null,null,null],[null,null,null,null],[null,null,null,null],[null,null,null,null]];
let movetexts = [[null,null,null,null],[null,null,null,null],[null,null,null,null],[null,null,null,null]];
let sq = [[],[],[],[]];
let bg = [[],[],[],[]];
let pc = [[],[],[],[]];
let hl = [[],[],[],[]];
let hsq = [[],[]];
let hpc = [[],[]];
let hhl = [[],[]];
let mvstack = [];
let cdstack = [];
let moves = 0;
const queryString = window.location.search.slice(1);
console.log(queryString);
let poscode = "43210000000056780000";
if(tb.checkCode(queryString).legal)poscode=queryString;
cdstack.push(poscode);
const loadcode = document.getElementById("loadcode");
function checkLoad(){
    let s = loadcode.value;
    if(s==""){
        loadcode.setCustomValidity("");
        window.location.href = window.location.origin + window.location.pathname;
        return;
    }
    let t = tb.checkCode(s);
    if(!t.legal){
        loadcode.setCustomValidity("Invalid or unreachable position!");
        loadcode.reportValidity();
    }
    else{
        loadcode.setCustomValidity("");
        window.location.href = window.location.origin + window.location.pathname + "?" + s;
    }
}
function inputLoad(){loadcode.setCustomValidity("");}
let reverse = false;
function DigitToSrc(c, dead=false){
    if(c=="0")return BLANK;
    if(dead){
        let ans = "";
        if(!reverse)if(c=="1")ans="Fd"; else ans="Sdr";
        else if(c=="1")ans="Fdr"; else ans="Sd";
        return `img/${ans}.png`; 
    }
    if(!reverse){
        let l = ["F", "J", "D", "P", "Sr", "Jr", "Dr", "Pr"];
        return `img/${l[Number(c)-1]}.png`;
    }
    let l = ["Fr", "Jr", "Dr", "Pr", "S", "J", "D", "P"];
    return `img/${l[Number(c)-1]}.png`;
}
for(let y=0;y<HBD;y++){ //board
    for(let x=0;x<WBD;x++){
        const square = document.createElement("div");
        const deepbg = document.createElement("img");
        const tbg = document.createElement("img");
        const piece = document.createElement("img");
        square.className = "square";
        square.dataset.x = x;
        square.dataset.y = HBD-1-y;
        square.dataset.s = (x==3&&y==3) ? "img/brc.png" : ((x==0&&y==0) ? "img/tlc.png" : "img/blank.png");

        deepbg.src = square.dataset.s;
        tbg.src = BLANK;
        tbg.className = "piece";

        piece.src = BLANK;
        piece.className = "piece";

        const highlight = document.createElement("img");
        highlight.src = BLANK;
        highlight.className = "piece";

        square.appendChild(deepbg);
        square.appendChild(tbg);
        square.appendChild(piece);
        square.appendChild(highlight);

        square.addEventListener("click", ()=>{squareClicked(x, HBD-1-y);});

        board.appendChild(square);
        sq[x][HBD-1-y] = square;
        bg[x][HBD-1-y] = tbg;
        pc[x][HBD-1-y] = piece;
        hl[x][HBD-1-y] = highlight;
    }
}
for(let y=0;y<4;y++){ //hands
    for(let x=0;x<2;x++){
        const square = document.createElement("div");
        const bg = document.createElement("img");
        const piece = document.createElement("img");
        square.className = "square";
        square.dataset.x = x;
        square.dataset.y = HBD-1-y;
        square.dataset.s = BLANK;

        bg.src = square.dataset.s;

        piece.src = BLANK;
        piece.className = "piece";

        const highlight = document.createElement("img");
        highlight.src = BLANK;
        highlight.className = "piece";

        square.appendChild(bg);
        square.appendChild(piece);
        square.appendChild(highlight);

        square.addEventListener("click", ()=>{squareClicked(x, HBD-1-y, true);});

        hands.appendChild(square);
        hsq[x][HBD-1-y] = square;
        hpc[x][HBD-1-y] = piece;
        hhl[x][HBD-1-y] = highlight;
    }
}
document.addEventListener("click",
    (e)=>{
        for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++)if(sq[i][j].contains(e.target))return;
        for(let i=0;i<2;i++)for(let j=0;j<4;j++)if(hsq[i][j].contains(e.target))return;
        outsideClicked();
    });
function hpc1d(n){return hpc[n%2][Math.floor(n/2)];}
function FlipBoard(){
    deselectAll();
    reverse = !reverse;
    updateBoard();
    console.log(`board flipped, reverse = ${reverse}`)
}
function updateBoard(){
    let jing1=Number(poscode[16]), di1=Number(poscode[17]), pye1=Number(poscode[18]);
    let jing2=2, di2=2, pye2=2;
    for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++){
        bg[i][j].src = BLANK;
        pc[reverse?(3-i):i][reverse?(3-j):j].src = DigitToSrc(poscode[j*4+i]);
        switch(poscode[j*4+i]){
            case "2": case "6": jing2--; break;
            case "3": case "7": di2--; break;
            case "4": case "8": pye2--; break;
        }
    }
    let check = tb.checkCode(poscode);
    if(check.ended){
        let i = check.end.underSq;
        if(reverse)i = 15-i;
        bg[i%4][Math.floor(i/4)].src = DigitToSrc(check.end.loser=="o"?"5":"1", true);
    }
    for(let i=0;i<8;i++)hpc1d(i).src = BLANK;
    jing2 -= jing1;
    di2 -= di1;
    pye2 -= pye1;
    let t = reverse ? 7 : 0;
    for(let i=0;i<jing1;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("2");
    for(let i=0;i<di1;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("3");
    for(let i=0;i<pye1;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("4");
    t = reverse ? 0 : 7;
    for(let i=0;i<jing2;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("6");
    for(let i=0;i<di2;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("7");
    for(let i=0;i<pye2;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("8");
}
function dotSquare(x, y){
    if(x<0 || x>3 || y<0 || y>3)return;
    hl[x][y].src = DOT;
}
function jiangToMove(){return poscode[19]=="0";}
function getPieceType(x, y, hand=false){
    if(hand){
        let jing1=Number(poscode[16]), di1=Number(poscode[17]), pye1=Number(poscode[18]);
        let jing2=2, di2=2, pye2=2;
        for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++)switch(poscode[j*4+i]){
            case "2": case "6": jing2--; break;
            case "3": case "7": di2--; break;
            case "4": case "8": pye2--; break;
        }
        jing2 -= jing1; di2 -= di1; pye2 -= pye1;
        let t = 2*y + x;
        if(jiangToMove()){
            let u = reverse ? 7 : 0;
            if(reverse?(t>(u-=jing1)):(t<(u+=jing1)))return "2";
            if(reverse?(t>(u-=di1)):(t<(u+=di1)))return "3";
            if(reverse?(t>(u-=pye1)):(t<(u+=pye1)))return "4";
            return "0";
        }
        else{
            let u = reverse ? 0 : 7;
            if(reverse?(t<(u+=jing2)):(t>(u-=jing2)))return "6";
            if(reverse?(t<(u+=di2)):(t>(u-=di2)))return "7";
            if(reverse?(t<(u+=pye2)):(t>(u-=pye2)))return "8";
            return "0";
        }
    }
    return poscode[UIToIndex(x, y)];
}
function replaceAtIndex(s, n, c){return s.slice(0,n) + c + s.slice(n+1);}
function switchTurn(s){return s.slice(0,19) + (s[19]=="0"?"1":"0");}
function minusOneCode(s, n){return s.slice(0,n) + (Number(s[n])-1) + s.slice(n+1);}
function UIToIndex(x, y){if(reverse)return 15-4*y-x; return 4*y+x;}
function XYToCoord(x, y){if(reverse)return String.fromCharCode(100 - x)+(4-y); return String.fromCharCode(97 + x)+(y+1);}
function PTToLetter(c){
    switch(c){
        case "1": case "5": return "G";
        case "2": case "6": return "J";
        case "3": case "7": return "D";
        case "4": case "8": return "P";
    }
    return null;
}
function selectSquare(x, y, hand=false){
    deselectAll();
    if(tb.checkCode(poscode).ended)return;
    let pt = getPieceType(x, y, hand);
    if(!(jiangToMove()&&(pt=="1"||pt=="2"||pt=="3"||pt=="4")) && !(!jiangToMove()&&(pt=="5"||pt=="6"||pt=="7"||pt=="8")))return;
    (hand?hhl:hl)[x][y].src = FRAME;
    selected = [x, y, hand];
    if(hand){
        for(let j=0;j<4;j++)for(let i=0;i<4;i++){
            if(getPieceType(i, j)!="0"){movetexts[i][j]=candidates[i][j]=null; continue;}
            candidates[i][j] = switchTurn(replaceAtIndex(poscode,UIToIndex(i,j),pt));
            movetexts[i][j] = `${PTToLetter(pt)}@${XYToCoord(i,j)}`;
            if(jiangToMove())candidates[i][j] = minusOneCode(candidates[i][j], Number(pt)+14);
            hl[i][j].src = DOT;
        }
    }
    else{
        let t = reverse ? (15-4*y-x) : (4*y+x);
        for(let i=0;i<4;i++)for(let j=0;j<4;j++){
            candidates[i][j] = tb.moveByCode(poscode, t, reverse ? (15-4*j-i) : (4*j+i));
            if(candidates[i][j]!=null){
                hl[i][j].src = DOT;
                movetexts[i][j] = `${PTToLetter(pt)}${XYToCoord(x,y)}${getPieceType(i,j)=="0"?"-":"x"}${XYToCoord(i,j)}`;
            }
        }
    }
}
function deselectAll(){
    selected = null;
    for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++){hl[i][j].src = BLANK;}
    for(let i=0;i<2;i++)for(let j=0;j<4;j++)hhl[i][j].src = BLANK;
}
function outsideClicked(){
    console.log("Clicked outside");
    deselectAll();
}
function squareClicked(x, y, hand=false){
    console.log("Clicked square:", `${hand?"h":""}`, String.fromCharCode(97 + x)+(y+1), `(${x}${y})`);
    if(!canselect)return;
    if(selected == null){
        selectSquare(x, y, hand);
    }
    else{
        if(x==selected[0] && y==selected[1] && hand==selected[2])deselectAll();
        else{
            if(hand || candidates[x][y]==null)selectSquare(x, y, hand);
            else{
                playMove(movetexts[x][y], candidates[x][y]);
            }
        }
    }
}
function Pic(s){
    return `<img src="${s}" style="height: 1.5rem;">`;
}
function MVPic(s){
    return `<img src="sprites/${s}.png" style="height: 7.5rem; margin: 0.25rem;">`;
}
function lastMove(){
    if(moves<=0)return;
    moves--;
    poscode = cdstack[moves];
    updateBoard();
    updateUI();
}
function nextMove(){
    if(moves>=mvstack.length)return;
    moves++;
    poscode = cdstack[moves];
    updateBoard();
    updateUI();
}
function goToMove(n){
    if(moves==n)return;
    moves = n;
    poscode = cdstack[n];
    updateBoard();
    updateUI();
}
function playMove(t, c){
    if(mvstack[moves] != t){
        while(mvstack.length>moves){
            mvstack.pop();
            cdstack.pop();
        }
        mvstack.push(t);
        cdstack.push(c);
    }
    moves++;
    poscode = c;
    deselectAll();
    updateBoard();
    updateUI();
}
const leftArrow = document.getElementById("leftArrow");
const rightArrow = document.getElementById("rightArrow");
const cmoveText = document.getElementById("cmoveText");
const fromCode = document.getElementById("fromCode");
const movesText = document.getElementById("movesText");
const whoToMove = document.getElementById("whoToMove");
const optionsText = document.getElementById("optionsText");
const currPos = document.getElementById("currPos");
let analyzeCount = 0;
function updateUI(){
    leftArrow.style.opacity = moves<=0 ? "0.33" : "1";
    rightArrow.style.opacity = moves>=mvstack.length ? "0.33" : "1";
    cmoveText.innerHTML = moves;
    fromCode.innerHTML = cdstack[0];
    let check = tb.checkCode(poscode);
    if(check.ended)whoToMove.innerHTML = `${poscode.slice(0,16).includes("1")?"jiàng":"srruài"} wins`;
    else whoToMove.innerHTML = `${poscode[19]=="0"?"jiàng":"srruài"} to play`;
    let mtans = "";
    for(let i=0;i<mvstack.length;i++){
        mtans += `<span ${i==moves-1?'style="color:#fff;"':''} class="clickable" onclick="goToMove(${i+1})">${i+1}.${mvstack[i]}</span> `;
    }
    movesText.innerHTML = mtans;
    if(!check.ended){
        optionsText.innerHTML = "Loading tablebase...";
        analyzeCount++;
        analyzePosition(poscode, analyzeCount);
    }
    else{
        analyzeCount++;
        optionsText.innerHTML = "";
    }
    currPos.innerHTML = poscode;
}
async function analyzePosition(pos, cnt) {
    await readyPromise;
    if(analyzeCount != cnt)return;
    const a = await tb.analyzeCode(table, pos);
    if(analyzeCount != cnt)return;
    let ans = "", m = a.moves;
    for(let i=0;i<m.length;i++){
        ans += `<div><span class="moveOption" onclick="playMove('${m[i].short}','${m[i].resultCode}')">${m[i].short}</span>${m[i].outcome}</div>`;
    }
    optionsText.innerHTML = ans;
}
updateBoard();
updateUI();
