// "How prepared are you?": count the statements the reader selects and update the score card.
// A reflection exercise only: the message describes the count, it does not assess anyone's risk.
(function(){
  const items=[...document.querySelectorAll("#reflect .reflect-item input")];
  const count=document.getElementById("reflectCount");
  const message=document.getElementById("reflectMessage");
  const segments=[...document.querySelectorAll("#reflect .reflect-meter i")];
  if(!items.length||!count)return;
  let touched=false;  // stay neutral until the reader selects something

  function say(n){
    if(!touched)return "Select the statements that apply to you.";
    if(n===items.length)return "You have every resource on this list. Many people in the places that warm the most have few of them.";
    if(n>=4)return "You have most of these. The ones you lack are where a heatwave would hit you hardest.";
    if(n>=2)return "You have some ways to cope, but a long heatwave would be hard to get through.";
    return "With few of these, extreme heat becomes dangerous. For many people in the hottest places, this is everyday life.";
  }

  function update(){
    const n=items.filter(input=>input.checked).length;
    count.textContent=n;
    segments.forEach((segment,i)=>segment.classList.toggle("on",i<n));
    message.textContent=say(n);
  }

  for(const input of items)input.addEventListener("change",()=>{touched=true;update()});
  update();
})();
