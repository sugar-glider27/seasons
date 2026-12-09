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



const impactIndicators = [
  {
    code: null,
    label: "Access to cooling",
    unit: "%",
    description: "Households with air conditioning"
  },
  {
    code: "SH_UHC_SCI",
    label: "Healthcare access",
    unit: "/100",
    description: "Essential health service coverage index"
  },
  {
    code: "SH.H2O.SMDW.ZS",
    label: "Water security",
    unit: "%",
    description: "Population using safely managed drinking water"
  },
  {
    code: null,
    label: "Adaptive resources",
    unit: "/100",
    description: "ND-GAIN climate adaptation readiness index"
  }
];

const coolingData = {
  USA: {value:90,year:"2025"},
  JPN: {value:93,year:"2025"},
  IND: {value:16,year:"2025"}
};

const impactCache = new Map();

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

async function getImpactIndicator(country, code) {
  const url = `https://api.worldbank.org/v2/country/${country}/indicator/${code}?format=json&per_page=100`;

  const response = await fetch(url);
  if (!response.ok) throw new Error("World Bank API unavailable");

  const result = await response.json();
  const rows = Array.isArray(result[1]) ? result[1] : [];

  const latest = rows
    .filter(row => row.value !== null && Number.isFinite(Number(row.value)))
    .sort((a, b) => Number(b.date) - Number(a.date))[0];

  return latest
    ? { value: Number(latest.value), year: latest.date }
    : null;
}

async function getImpactCountry(code){
  if(!impactCache.has(code)){
    const request=Promise.all(
      impactIndicators.map(async ind=>{
        if(ind.label==="Access to cooling"){
          return coolingData[code]??null;
        }
        if(ind.label==="Adaptive resources"){
          try{
            const readiness=await getReadinessData();
            return readiness.get(code)??null;
          }catch(error){
            console.error("Unable to load ND-GAIN readiness data:",error);
            return null;
          }
        }
        if(!ind.code)return null;
        return getImpactIndicator(code,ind.code).catch(()=>null);
      })
    );
    impactCache.set(code,request);
  }
  return impactCache.get(code);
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
      const value = data ? data.value.toFixed(1) : "N/A";
      const width = data ? Math.max(0, Math.min(100, data.value)) : 0;

      const metric = document.createElement("div");
      metric.className = "country-metric";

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

    function showOptions(){
      const query=input.value.trim().toLowerCase();
      matches=sorted.filter(([code,name])=>name.toLowerCase().includes(query)).slice(0,12);
      activeIndex=0;
      menu.replaceChildren();

      matches.forEach(([code,name],i)=>{
        const button=document.createElement("button");
        button.type="button";
        button.textContent=name;
        button.className="country-option";
        button.addEventListener("click",()=>chooseCountry(code,name));
        menu.appendChild(button);
      });

      menu.hidden=matches.length===0;
    }

    input.addEventListener("input",showOptions);

    input.addEventListener("focus",()=>{
      input.select();
      showOptions();
    });

    input.addEventListener("keydown",e=>{
      if(e.key==="Escape"){
        input.value=countries[selectedCode];
        menu.hidden=true;
      }
      if(e.key==="Enter"&&!menu.hidden&&matches.length){
        e.preventDefault();
        chooseCountry(...matches[activeIndex]);
      }
      if(e.key==="ArrowDown"&&!menu.hidden){
        e.preventDefault();
        activeIndex=(activeIndex+1)%matches.length;
        [...menu.children].forEach((button,i)=>{
          button.classList.toggle("active",i===activeIndex);
        });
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
