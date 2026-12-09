const countries = {
  USA: "United States",
  BGD: "Bangladesh",
  JPN: "Japan",
  IND: "India",
  VNM: "Vietnam",
  PHL: "Philippines",
  BRA: "Brazil",
  NGA: "Nigeria",
  DEU: "Germany",
  KEN: "Kenya",
  GBR: "United Kingdom",
  AUS: "Australia"
};



// Four rows per country card. heat_days, health and water come from data/impact.csv (built by
// scripts/impact_data.py); readiness comes from the ND-GAIN file data/readiness.csv.
// max sets the bar's full width; the dangerous-heat bar is the share of the year.
const impactIndicators = [
  {
    key: "heat_days",
    exposure: true,  // more is worse: drawn in its own color
    label: "Hot days",
    unit: " days/yr",
    description: "Days above 30°C",
    max: 365,
    digits: 0
  },
  {
    key: "health",
    label: "Healthcare access",
    unit: "/100",
    description: "Essential health service coverage index",
    max: 100
  },
  {
    key: "water",
    label: "Water security",
    unit: "%",
    description: "Population using safely managed drinking water",
    max: 100
  },
  {
    key: "readiness",
    label: "Adaptive resources",
    unit: "/100",
    description: "ND-GAIN climate adaptation readiness index",
    max: 100
  }
];

let readinessPromise;

function getReadinessData(){
  if(!readinessPromise){
    readinessPromise=d3.csv("data/readiness.csv").then(rows=>{
      const lookup=new Map();
      for(const row of rows){
        if(row.ISO3 && row.Name) countries[row.ISO3.trim()]=row.Name.trim();
        const years=Object.keys(row).filter(key=>/^\d{4}$/.test(key)).sort((a,b)=>Number(b)-Number(a));
        const year=years.find(y=>row[y]!==""&&row[y]!=null&&Number.isFinite(Number(row[y])));
        if(year){
          lookup.set(row.ISO3.trim(),{
            value:Number(row[year])*100,
            year
          });
        }
      }
      return lookup;
    });
  }
  return readinessPromise;
}

let impactPromise;

// One row per country: heat days (2015–2024 average) and the latest World Bank values with their years.
function getImpactData(){
  if(!impactPromise){
    impactPromise=d3.csv("data/impact.csv").then(rows=>{
      const lookup=new Map();
      const cell=(value,year)=>value===""?null:{value:Number(value),year};
      for(const row of rows){
        lookup.set(row.ISO3,{
          heat_days:cell(row.heat_days,"2015–2024 average"),
          health:cell(row.health,row.health_year),
          water:cell(row.water,row.water_year)
        });
      }
      return lookup;
    });
  }
  return impactPromise;
}

async function getImpactCountry(code){
  const [impact,readiness]=await Promise.all([getImpactData(),getReadinessData()]);
  const row={...(impact.get(code)||{}),readiness:readiness.get(code)??null};
  return impactIndicators.map(ind=>row[ind.key]??null);
}


async function renderImpactCountry(code, side) {
  const name = document.getElementById(`countryName${side}`);
  const stats = document.getElementById(`countryStats${side}`);

  name.textContent = countries[code];
  stats.innerHTML = '<p class="country-loading">Loading country data...</p>';

  const currentCode = code;

  try {
    const values = await getImpactCountry(code);

    // Ignore older responses if the user switched countries quickly.
    if(document.getElementById(`country${side}`).dataset.code!==currentCode)return;

    stats.innerHTML = "";

    impactIndicators.forEach((indicator, i) => {
      const data = values[i];
      const value = data ? data.value.toFixed(indicator.digits ?? 1) : "N/A";
      const width = data ? Math.max(0, Math.min(100, data.value / indicator.max * 100)) : 0;

      const metric = document.createElement("div");
      metric.className = "country-metric" + (indicator.exposure ? " exposure" : "");

      metric.innerHTML = `
        <div class="country-metric-head">
          <span>${indicator.label}</span>
          <b>${value}${data ? indicator.unit : ""}</b>
        </div>
        <div class="country-bar">
          <div class="country-bar-fill" style="width:${width}%"></div>
        </div>
       <small class="country-year">${indicator.description} · ${data ? data.year : "Data unavailable"}</small>
      `;

      stats.appendChild(metric);
    });
  } catch (error) {
    stats.textContent = "Unable to load country data.";
  }
}



async function initImpactComparison(){
  try{
    await getReadinessData();
  }catch(error){
    console.error("Could not load country list:",error);
  }

  const sorted=Object.entries(countries).sort((a,b)=>a[1].localeCompare(b[1]));

  ["A","B"].forEach(side=>{
    const input=document.getElementById(`country${side}`);
    const menu=document.getElementById(`countryOptions${side}`);
    let selectedCode=side==="A"?"USA":"BGD";
    let matches=[];
    let activeIndex=0;

    function chooseCountry(code,name){
      selectedCode=code;
      input.dataset.code=code;
      input.value=name;
      menu.hidden=true;
      renderImpactCountry(code,side);
    }

    // Highlight one option and keep it scrolled into view.
    function setActive(i){
      activeIndex=i;
      [...menu.children].forEach((button,k)=>button.classList.toggle("active",k===i));
      menu.children[i]?.scrollIntoView({block:"nearest"});
    }

    // all=true lists every country (on focus or the arrow); otherwise filter by what was typed.
    function showOptions(all=false){
      const query=all?"":input.value.trim().toLowerCase();
      matches=sorted.filter(([code,name])=>name.toLowerCase().includes(query));
      menu.replaceChildren();

      matches.forEach(([code,name])=>{
        const button=document.createElement("button");
        button.type="button";
        button.textContent=name;
        button.className="country-option"+(code===selectedCode?" selected":"");
        button.addEventListener("click",()=>chooseCountry(code,name));
        menu.appendChild(button);
      });

      menu.hidden=matches.length===0;
      // Start at the current country when showing the full list, else at the first match.
      setActive(all?Math.max(0,matches.findIndex(([code])=>code===selectedCode)):0);
    }

    input.addEventListener("input",()=>showOptions());

    input.addEventListener("focus",()=>{
      input.select();
      showOptions(true);
    });
    // Clicking the field again (or its arrow) reopens the full list after it was closed.
    input.addEventListener("click",()=>{if(menu.hidden)showOptions(true)});

    input.addEventListener("keydown",e=>{
      if(e.key==="Escape"){
        input.value=countries[selectedCode];
        menu.hidden=true;
      }
      if(e.key==="Enter"&&!menu.hidden&&matches.length){
        e.preventDefault();
        chooseCountry(...matches[activeIndex]);
      }
      if((e.key==="ArrowDown"||e.key==="ArrowUp")&&matches.length){
        e.preventDefault();
        if(menu.hidden){showOptions(true);return}
        const step=e.key==="ArrowDown"?1:-1;
        setActive((activeIndex+step+matches.length)%matches.length);
      }
    });

    document.addEventListener("pointerdown",e=>{
      if(!input.closest(".country-search").contains(e.target)){
        menu.hidden=true;
        input.value=countries[selectedCode];
      }
    });

    input.dataset.code=selectedCode;
    input.value=countries[selectedCode];
    renderImpactCountry(selectedCode,side);
  });
}


document.addEventListener("DOMContentLoaded", initImpactComparison);
