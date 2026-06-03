// 英雄选择管理器模块

class HeroSelectManager {
    constructor(game) {
        this.game = game;
        this.currentFilter = 'all';
        this.selectedHeroKey = null;
        this.heroDatabase = HERO_DATABASE;
        this.selectedHeroes = [];
    }

    init() {
        this.renderHeroGrid();
        this.updateHeroCount();
    }

    showHeroSelect(playerCount, callback) {
        document.getElementById('hero-select-screen').style.display = 'flex';
        this.selectedHeroes = [];
        this.renderHeroGrid();
        this.updateHeroCount();
        
        if (callback) {
            this.onSelectionComplete = callback;
        }
    }

    renderHeroGrid() {
        const grid = document.getElementById('hero-grid-optimized');
        if (!grid) return;

        grid.innerHTML = '';
        const heroes = this.getFilteredHeroes();

        heroes.forEach(([heroKey, hero]) => {
            const heroCard = this.createHeroCard(heroKey, hero);
            grid.appendChild(heroCard);
        });
    }

    createHeroCard(heroKey, hero) {
        const card = document.createElement('div');
        card.className = `hero-card-optimized faction-${hero.faction}`;
        card.dataset.heroKey = heroKey;

        const factionClass = `faction-${hero.faction}`;

        card.innerHTML = `
            <div class="hero-avatar-optimized"></div>
            <div class="hero-name-optimized faction-text-${hero.faction}">${hero.name}</div>
            <div class="hero-info-row">
                <span class="faction-badge-optimized ${factionClass}">${GAME_CONSTANTS.FACTION_NAMES[hero.faction]}</span>
                <span class="hp-badge">${hero.hp}血</span>
                <span class="gender-badge gender-${hero.gender}">${hero.gender === 'male' ? '♂' : '♀'}</span>
            </div>
            <div class="hero-skills-optimized">
                ${hero.skills.map(skill => `<span class="skill-tag">${skill.name}</span>`).join('')}
            </div>
            <div class="hero-description">
                ${hero.skills.map(skill => `<strong>${skill.name}</strong>：${skill.description}`).join('<br>')}
            </div>
        `;

        const avatarDiv = card.querySelector('.hero-avatar-optimized');
        if (hero.avatar) {
            const img = document.createElement('img');
            img.src = hero.avatar;
            img.alt = hero.name;
            img.onerror = () => {
                avatarDiv.textContent = hero.name[0];
            };
            avatarDiv.appendChild(img);
        } else {
            avatarDiv.textContent = hero.name[0];
        }

        card.onclick = () => this.selectHero(heroKey, card);

        if (this.selectedHeroKey === heroKey) {
            card.classList.add('selected');
        }

        return card;
    }

    filterByFaction(faction) {
        this.currentFilter = faction;
        this.updateFilterButtons();
        this.renderHeroGrid();
        this.updateHeroCount();
    }

    updateFilterButtons() {
        document.querySelectorAll('.faction-filter-btn').forEach(btn => {
            btn.classList.remove('active');
            if (btn.dataset.faction === this.currentFilter) {
                btn.classList.add('active');
            }
        });
    }

    getFilteredHeroes() {
        const allHeroes = Object.entries(this.heroDatabase);
        if (this.currentFilter === 'all') {
            return allHeroes;
        }
        return allHeroes.filter(([key, hero]) => hero.faction === this.currentFilter);
    }

    selectHero(heroKey, cardElement) {
        document.querySelectorAll('.hero-card-optimized').forEach(card => {
            card.classList.remove('selected');
        });

        if (cardElement) {
            cardElement.classList.add('selected');
        }

        this.selectedHeroKey = heroKey;
        if (this.game) {
            this.game.selectedHero = heroKey;
        }

        this.updateSelectedPreview();
        this.updateStartButton();
    }

    confirmHeroSelection() {
        if (!this.selectedHeroKey) {
            return false;
        }
        
        const hero = this.heroDatabase[this.selectedHeroKey];
        if (!hero) {
            return false;
        }
        
        this.selectedHeroes.push({
            key: this.selectedHeroKey,
            hero: hero
        });
        
        if (this.onSelectionComplete) {
            this.onSelectionComplete(this.selectedHeroKey, hero);
        }
        
        return true;
    }

    getRandomHeroes(count) {
        const allHeroes = Object.entries(this.heroDatabase);
        const shuffled = allHeroes.sort(() => Math.random() - 0.5);
        return shuffled.slice(0, count);
    }

    randomHero() {
        const heroes = this.getFilteredHeroes();
        if (heroes.length === 0) return;

        const randomIndex = Utils.randomInt(0, heroes.length - 1);
        const [heroKey, _] = heroes[randomIndex];

        const cardElement = document.querySelector(`.hero-card-optimized[data-hero-key="${heroKey}"]`);
        this.selectHero(heroKey, cardElement);
    }

    updateSelectedPreview() {
        const preview = document.getElementById('selected-hero-preview');
        if (!preview) return;

        if (this.selectedHeroKey && this.heroDatabase[this.selectedHeroKey]) {
            const hero = this.heroDatabase[this.selectedHeroKey];
            preview.textContent = `已选择：${hero.name}`;
            preview.classList.remove('empty');
        } else {
            preview.textContent = '请选择一位武将';
            preview.classList.add('empty');
        }
    }

    updateStartButton() {
        const startBtn = document.getElementById('hero-start-btn');
        if (startBtn) {
            startBtn.disabled = !this.selectedHeroKey;
        }
    }

    updateHeroCount() {
        const countEl = document.getElementById('hero-count-display');
        if (countEl) {
            countEl.textContent = this.getFilteredHeroes().length;
        }
    }

    reset() {
        this.selectedHeroKey = null;
        this.currentFilter = 'all';
        this.selectedHeroes = [];
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HeroSelectManager };
}
