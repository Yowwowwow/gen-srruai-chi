const WBD = 4; //board width
const HBD = 4; //board height
const MVSC = 16; //how many moves it takes to spawn a silver carrot
const WINSCORE = 100;
const MILESTONES = [10, 25, 50, 75, 100];
const MSIMGS = ["sprites/ctm10.png", "sprites/ctm25.png", "sprites/ctm50.png", "sprites/ctm75.png", "sprites/ctmvictory.png"];
const SAVEKEY = "ctmcurr"; //the current game
const BESTKEY = "ctmbest"; //highest score and how many moves it took
const WINSKEY = "ctmwins"; //total games won
const FASTKEY = "ctmfast"; //fastest win
const TPTSKEY = "ctmtpts"; //total points ever earned, excluding the current game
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
const MAXGUESSES = 10;
const animals = ["sprites/rabbit.png","sprites/frog.png","sprites/cat.png","sprites/dog.png","sprites/horse.png","sprites/camel.png","sprites/elephant.png","sprites/giraffe.png","sprites/zebra.png"]
const BLANK = "img/blank.png";
const DOT = "img/circle.png";
const CARROT = "sprites/carrot.png";
const GCARR = "sprites/gcarrot.png";
const SCARR = "sprites/scarrot.png";
const MONSTER = "sprites/tmonster.png";
const ROCK = "sprites/rock.png";
const RABBIT = "sprites/rabbit.png";
const FROG = "sprites/frog.png";
const CAT = "sprites/cat.png";
const DOG = "sprites/dog.png";
const HORSE = "sprites/horse.png";
const CAMEL = "sprites/camel.png";
const ELEPHANT = "sprites/elephant.png";
const GIRAFFE = "sprites/giraffe.png";
const ZEBRA = "sprites/zebra.png";
const GECKO = "sprites/gecko.png";
const ANIMALS = [RABBIT,CAT,FROG,HORSE,ELEPHANT,DOG,CAMEL,ZEBRA,GECKO];
const FOOD = [CARROT,SCARR,GCARR];
const POSSIBLEOBJ = [RABBIT,CAT,FROG,HORSE,ELEPHANT,DOG,CAMEL,ZEBRA,GECKO,MONSTER,CARROT,SCARR,GCARR];
const CHARR = [ROCK,RABBIT,FROG,CAT,DOG,HORSE,CAMEL,ELEPHANT,GIRAFFE,ZEBRA,MONSTER]
const FRAME = "sprites/selected.png";
const RCIRCLE = "sprites/redcircle.png";
const EMJ = {"sprites/carrot.png":"🥕","sprites/monster.png":"👾","sprites/rock.png":"🪨","sprites/rabbit.png":"🐰","sprites/frog.png":"🐸","sprites/cat.png":"🐱","sprites/dog.png":"🐶","sprites/horse.png":"🐴","sprites/camel.png":"🐫","sprites/elephant.png":"🐘","sprites/giraffe.png":"🦒","sprites/zebra.png":"🦓"}
const EN_month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isInfinite = "Infinite" === window.location.href.split('?')[1];
const honestToggle = document.getElementById("honestToggle");
const ABBR = {
    [RABBIT]:"R", "R":RABBIT,
    [CAT]:"C", "C":CAT,
    [FROG]:"F", "F":FROG,
    [HORSE]:"H", "H":HORSE,
    [ELEPHANT]:"E", "E":ELEPHANT,
    [DOG]:"D", "D":DOG,
    [CAMEL]:"L", "L":CAMEL,
    [ZEBRA]:"Z", "Z":ZEBRA,
    [GECKO]:"G", "G":GECKO,
    [MONSTER]:"M", "M":MONSTER,
    [CARROT]:"A", "A":CARROT,
    [SCARR]:"S", "S":SCARR,
    [GCARR]:"O", "O":GCARR
};
let msindex = 0; //milestone index
let winning = false;
let gameover = false;
let canselect = true;
let selected = null;
let sq = [[],[],[],[]];
let pc = [[],[],[],[]];
let hl = [[],[],[],[]];
let hsq = [[],[]];
let hpc = [[],[]];
let hhl = [[],[]];
let tpts = 0; //temp points
let tmvs = 0; //temp moves
let moves = 0;
let points = 0;
let gotsave = false;
let poscode = "43210000000056780000";
let reverse = false;
function DigitToSrc(c){
    if(c=="0")return BLANK;
    let ans = "";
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
        const bg = document.createElement("img");
        const piece = document.createElement("img");
        square.className = "square";
        square.dataset.x = x;
        square.dataset.y = HBD-1-y;
        square.dataset.s = (x==3&&y==3) ? "img/brc.png" : ((x==0&&y==0) ? "img/tlc.png" : "img/blank.png");

        bg.src = square.dataset.s;

        piece.src = BLANK;
        piece.className = "piece";

        const highlight = document.createElement("img");
        highlight.src = BLANK;
        highlight.className = "piece";

        square.appendChild(bg);
        square.appendChild(piece);
        square.appendChild(highlight);

        square.addEventListener("click", ()=>{squareClicked(x, HBD-1-y);});

        board.appendChild(square);
        sq[x][HBD-1-y] = square;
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
updateBoard();
UpdateUI();
document.addEventListener("click",
    (e)=>{
        for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++)if(sq[i][j].contains(e.target))return;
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
    let jingH=Number(poscode[16]), diH=Number(poscode[17]), pyeH=Number(poscode[18]);
    let jingC=2, diC=2, pyeC=2;
    for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++){
        pc[reverse?(3-i):i][reverse?(3-j):j].src = DigitToSrc(poscode[j*4+i]);
        switch(poscode[j*4+i]){
            case "2": case "6": jingC--; break;
            case "3": case "7": diC--; break;
            case "4": case "8": pyeC--; break;
        }
    }
    for(let i=0;i<8;i++)hpc1d(i).src = BLANK;
    jingC -= jingH;
    diC -= diH;
    pyeC -= pyeH;
    //console.log(jingH, diH, pyeH);
    //console.log(jingC, diC, pyeC);
    let t = reverse ? 7 : 0;
    for(let i=0;i<jingH;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("2");
    for(let i=0;i<diH;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("3");
    for(let i=0;i<pyeH;i++,t+=reverse?-1:1)hpc1d(t).src = DigitToSrc("4");
    t = reverse ? 0 : 7;
    for(let i=0;i<jingC;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("6");
    for(let i=0;i<diC;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("7");
    for(let i=0;i<pyeC;i++,t+=reverse?1:-1)hpc1d(t).src = DigitToSrc("8");
}
function dotSquare(x, y){
    if(x<0 || x>3 || y<0 || y>3)return;
    hl[x][y].src = DOT;
}
function selectSquare(x, y, hand=false){
    deselectAll();
    selected = [x,y,hand];
    //implement move highlight, must account for reverse feature (switches player view)
}
function deselectAll(){
    selected = null;
    for(let i=0;i<WBD;i++)for(let j=0;j<HBD;j++)hl[i][j].src = BLANK;
    guessesText.innerHTML="";
}
function outsideClicked(){
    console.log("Clicked outside");
    deselectAll();
}
function movePiece(x, y){
    canselect = false;
    console.log(`Move (${selected}) to (${x},${y})`);
    moves++;
    animateMove(selected[0], selected[1], x, y);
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
            //move piece or deselect all
        }
    }
}
function completeMove(a, b, x, y){
    if(bd[x][y]==CARROT)points += 1;
    else if(bd[x][y]==SCARR)points += 2;
    else if(bd[x][y]==GCARR)points += 4;
    bd[x][y] = mergeResult(bd[a][b], bd[x][y]);
    bd[a][b] = rngAnimal(a, b);
    updateBoard();
    canselect = true;
    console.log(`moves: ${moves}   score: ${points}`);
    let pluswin = false;
    if(winning==false && checkWin()){
        winning = true;
        pluswin = true;
        VBGdiv.innerHTML = `<img src="sprites/circle.png" id="victory-background"><img src="sprites/circle.png" id="victory-background2">`;
    }
    for(;msindex<MILESTONES.length;msindex++){
        if(points<MILESTONES[msindex])break;
        victoryEffect.classList.remove("show");
        victoryEffect.src = MSIMGS[msindex];
        void victoryEffect.offsetWidth;
        victoryEffect.classList.add("show");
    }
    if(checkGameOver())gameover = true;
    UpdateUI(true);
    saveGame(pluswin);
}
function Pic(s){
    return `<img src="${s}" style="height: 1.5rem;">`;
}
function MVPic(s){
    return `<img src="sprites/${s}.png" style="height: 7.5rem; margin: 0.25rem;">`;
}
function UpdateUI(scoreOnly=false){
    const scoreTexts = [
        `Score: ${points}&nbsp;&nbsp;&nbsp;Moves: ${moves}`,
        `分數：${points}&nbsp;&nbsp;&nbsp;步數：${moves}`,
        `分数：${points}&nbsp;&nbsp;&nbsp;步数：${moves}`,
        `スコア：${points}&nbsp;&nbsp;&nbsp;手数：${moves}`
    ];
    const highScoreTexts = [
        "&nbsp;&nbsp;&nbsp;High score!",
        "&nbsp;&nbsp;&nbsp;新紀錄！",
        "&nbsp;&nbsp;&nbsp;新纪录！",
        "&nbsp;&nbsp;&nbsp;ハイスコア！"
    ];
    const winningTexts = [
        `YOU WIN! ⭐⭐⭐`,// (Score reached ${WINSCORE})`,
        `勝利！⭐⭐⭐`,//（分數達到${WINSCORE}）`,
        `胜利！⭐⭐⭐`,//（分数达到${WINSCORE}）`,
        `YOU WIN! ⭐⭐⭐`,//（スコア${WINSCORE}到達）`
    ];
    const gameoverTexts = [
        `GAME OVER`,
        `GAME OVER`,
        `GAME OVER`,
        `GAME OVER`
    ];
    let st = scoreTexts[language];
    if(isHighScoring()) st += highScoreTexts[language];
    if(winning)st += `<br>${winningTexts[language]}`;
    if(gameover)st += `<br>${gameoverTexts[language]}`;
    scoreText.innerHTML = st;

    if(scoreOnly)return;

    const restartTexts = ["Restart", "重新開始", "重新开始", "リスタート"];
    const restartAsks = ["Start a new game?", "是否重開一局新遊戲？", "是否重开一局新游戏？", "新しいゲームを始めますか？"];
    const yesTexts = ["Yes", "是", "是", "はい"];
    const noTexts = ["No", "否", "否", "いいえ"];
    restartTitle.innerHTML = restartTexts[language];
    restartAsk.innerHTML = restartAsks[language];
    restartYesBtn.innerHTML = yesTexts[language];
    restartNoBtn.innerHTML = noTexts[language];

    const statsTitles = ["Statistics", "遊玩紀錄", "游玩纪录", "統計情報"];
    let hs = localStorage.getItem(BESTKEY)?.split(',') ?? ["-","-"];
    if(hs.length!=2)hs = ["-","-"];
    for(let i=0;i<2;i++){
        hs[i] = parseInt(hs[i]);
        if(!Number.isInteger(hs[i]))hs[i]="-";
    }
    let fw = parseInt(localStorage.getItem(FASTKEY));
    if(!Number.isInteger(fw))fw = "-";
    let tw = parseInt(localStorage.getItem(WINSKEY));
    if(!Number.isInteger(tw))tw = 0;
    let tso = parseInt(localStorage.getItem(TPTSKEY));
    if(!Number.isInteger(tso))tso = points; else tso += points;
    const statsTexts = [
        `
            High Score: ${hs[0]} (${hs[1]} moves)<br>
            Fastest Win: ${fw} moves<br>
            Total Wins: ${tw}<br>
            Total Score: ${tso}
        `,
        `
            最高分：${hs[0]}（${hs[1]}步）<br>
            最快勝利：${fw}步<br>
            總勝利數：${tw}<br>
            總得分：${tso}
        `,
        `
            最高分：${hs[0]}（${hs[1]}步）<br>
            最快胜利：${fw}步<br>
            总胜利数：${tw}<br>
            总得分：${tso}
        `,
        `
            ハイスコア：${hs[0]}（${hs[1]}手）<br>
            最速勝利：${fw}手<br>
            総勝利数：${tw}<br>
            合計スコア：${tso}
        `
    ];
    statsTitle.innerHTML = statsTitles[language];
    statsContent.innerHTML = statsTexts[language];

    const helpTitles = ["How to Play","遊戲規則","游戏规则","遊び方"];
    const helpContents = [
        `
            Merge animals, eat carrots, get ${WINSCORE} points to win!<br>
            If you merge two identical animals except ${Pic(RABBIT)} and ${Pic(CAT)}, they turn into a ${Pic(CARROT)} if their move doesn't contain the number 3, or a ${Pic(GCARR)} if it does! Each ${Pic(CARROT)} grants 1 point when eaten, and each ${Pic(GCARR)} grants 4.<br>
            Other merges create an animal whose move is the sum of the two animals you use. However, if a number higher than 3 appears in that animal's move, it becomes a ${Pic(MONSTER)} instead! ${Pic(MONSTER)} can't move, and no one can move to it!<br>
            Additionally, a bonus ${Pic(SCARR)} spawns for every ${MVSC} moves you make. It grants 2 points when eaten!<br>
            How the animals move:<br>
            ${MVPic("01")} Rabbit: (0,1)<br>
            ${MVPic("11")} Cat: (1,1)<br>
            ${MVPic("02")} Frog: (0,2)<br>
            ${MVPic("12")} Horse: (1,2)<br>
            ${MVPic("22")} Elephant: (2,2)<br>
            ${MVPic("03")} Dog: (0,3)<br>
            ${MVPic("13")} Camel: (1,3)<br>
            ${MVPic("23")} Zebra: (2,3)<br>
            ${MVPic("33")} Gecko: (3,3)
        `,
        `
            結合動物，吃胡蘿蔔，得到${WINSCORE}分以勝利！<br>
            若把${Pic(RABBIT)}和${Pic(CAT)}以外的兩隻相同動物結合，只要該動物的走法不含數字3就會合出${Pic(CARROT)}，否則會合出${Pic(GCARR)}！吃到${Pic(CARROT)}可以得1分，而${Pic(GCARR)}則是4分。<br>
            其他結合會合出走法為所使用的兩隻動物走法之和的動物，但若合出的走法含有大於3的數字，則會變成${Pic(MONSTER)}！${Pic(MONSTER)}不能移動，動物也不能移到${Pic(MONSTER)}上！<br>
            此外，每走${MVSC}步就會生成一根獎勵${Pic(SCARR)}。若吃到就會得2分！<br>
            動物的移動方式：<br>
            ${MVPic("01")} 兔：(0,1)<br>
            ${MVPic("11")} 貓：(1,1)<br>
            ${MVPic("02")} 蛙：(0,2)<br>
            ${MVPic("12")} 馬：(1,2)<br>
            ${MVPic("22")} 象：(2,2)<br>
            ${MVPic("03")} 狗：(0,3)<br>
            ${MVPic("13")} 駱駝：(1,3)<br>
            ${MVPic("23")} 斑馬：(2,3)<br>
            ${MVPic("33")} 守宮：(3,3)
        `,
        `
            结合动物，吃胡萝卜，得到${WINSCORE}分以胜利！<br>
            若把${Pic(RABBIT)}和${Pic(CAT)}以外的两只相同动物结合，只要该动物的走法不含数字3就会合出${Pic(CARROT)}，否则会合出${Pic(GCARR)}！吃到${Pic(CARROT)}可以得1分，而${Pic(GCARR)}则是4分。<br>
            其他结合会合出走法为所使用的两只动物走法之和的动物，但若合出的走法含有大于3的数字，则会变成${Pic(MONSTER)}！${Pic(MONSTER)}不能移动，动物也不能移到${Pic(MONSTER)}上！<br>
            此外，每走${MVSC}步就会生成一根奖励${Pic(SCARR)}。若吃到就会得2分！<br>
            动物的移动方式：<br>
            ${MVPic("01")} 兔：(0,1)<br>
            ${MVPic("11")} 猫：(1,1)<br>
            ${MVPic("02")} 蛙：(0,2)<br>
            ${MVPic("12")} 马：(1,2)<br>
            ${MVPic("22")} 象：(2,2)<br>
            ${MVPic("03")} 狗：(0,3)<br>
            ${MVPic("13")} 骆驼：(1,3)<br>
            ${MVPic("23")} 斑马：(2,3)<br>
            ${MVPic("33")} 守宫：(3,3)
        `,
        `
            動物を合体させて、ニンジンを食べて、${WINSCORE}ポイント獲得でWIN！<br>
            ${Pic(RABBIT)}と${Pic(CAT)}以外の同じ動物同士を合体させると、その動物の動きに数字の3が含まれていなければ${Pic(CARROT)}、含まれていれば${Pic(GCARR)}になります！${Pic(CARROT)}を食べると1ポイント、${Pic(GCARR)}を食べると4ポイント獲得できます。<br>
            それ以外の合体では、2匹の動きを足し合わせた動きの動物になります。ただし、その動きに3より大きい数字が含まれる場合は、代わりに${Pic(MONSTER)}になります！${Pic(MONSTER)}は動けず、他の動物もそのマスへ移動できません！<br>
            さらに、${MVSC}手ごとにボーナスの${Pic(SCARR)}が出現します。食べると2ポイント獲得できます！<br>
            動物の動き方：<br>
            ${MVPic("01")} ウサギ：(0,1)<br>
            ${MVPic("11")} ネコ：(1,1)<br>
            ${MVPic("02")} カエル：(0,2)<br>
            ${MVPic("12")} ウマ：(1,2)<br>
            ${MVPic("22")} ゾウ：(2,2)<br>
            ${MVPic("03")} イヌ：(0,3)<br>
            ${MVPic("13")} ラクダ：(1,3)<br>
            ${MVPic("23")} シマウマ：(2,3)<br>
            ${MVPic("33")} ヤモリ：(3,3)
        `
    ];
    helpTitle.innerHTML = helpTitles[language];
    helpContent.innerHTML = helpContents[language];
}